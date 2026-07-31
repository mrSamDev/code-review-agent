import { sql } from "drizzle-orm";
import type { Redis } from "ioredis";

import type { Db } from "@/db/client";
import { getLogger } from "@/observability/logger";

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;


export interface ResolutionQuery {
  repo: string;
  filePath: string;
  category: string;
}

export interface ResolutionRate {
  rate: number;
  total: number;
  resolved: number;
}

export interface ResolutionCacheConfig {
  redisTtlSeconds?: number;
  batchSize?: number;
}

export const DEFAULT_CONFIG: Required<ResolutionCacheConfig> = {
  redisTtlSeconds: 300, // 5 minutes
  batchSize: 100,
};


function buildCacheKey(query: ResolutionQuery): string {
  return `${query.repo}|${query.filePath}|${query.category}`;
}

/**
 * Prevents duplicate lookups within same review.
 */
class RequestCache {
  private cache = new Map<string, ResolutionRate>();

  get(key: string): ResolutionRate | undefined {
    return this.cache.get(key);
  }

  set(key: string, value: ResolutionRate): void {
    this.cache.set(key, value);
  }

  has(key: string): boolean {
    return this.cache.has(key);
  }

  clear(): void {
    this.cache.clear();
  }
}


const logger = getLogger();

async function getFromRedis(redis: Redis, key: string): Promise<ResolutionRate | null> {
  try {
    const data = await redis.get(`resolution:${key}`);
    if (data) {
      return JSON.parse(data) as ResolutionRate;
    }
  } catch (error) {
    logger.warn({ error: (error as Error).message, key }, "Redis cache miss");
  }
  return null;
}

async function setInRedis(
  redis: Redis,
  key: string,
  value: ResolutionRate,
  ttlSeconds: number
): Promise<void> {
  try {
    await redis.setex(`resolution:${key}`, ttlSeconds, JSON.stringify(value));
  } catch (error) {
    logger.warn({ error: (error as Error).message, key }, "Failed to cache in Redis");
  }
}


/**
 * Batch query using VALUES + JOIN.
 * PostgreSQL-optimized pattern for bulk lookups.
 */
async function batchQueryFromDb(
  db: Db,
  queries: ResolutionQuery[],
  thirtyDaysAgo: Date
): Promise<Map<string, ResolutionRate>> {
  if (queries.length === 0) return new Map();

  const results = new Map<string, ResolutionRate>();

  const uniqueQueries = Array.from(new Set(queries.map((q) => buildCacheKey(q)))).map((key) => {
    const [repo, filePath, category] = key.split("|");
    return { repo, filePath, category };
  });

  const values = uniqueQueries
    .map((q) => sql`(${q.repo}, ${q.filePath}, ${q.category})`)
    .reduce((acc, val) => sql`${acc}, ${val}`);

  const rows = await db.execute(sql`
    SELECT
      v.repo,
      v."filePath",
      v.category,
      COUNT(fo.id) as total,
      COUNT(fo.id) FILTER (WHERE fo.status = 'resolved') as resolved
    FROM (VALUES ${values}) AS v(repo, "filePath", category)
    LEFT JOIN findings f ON
      f.repo = v.repo AND
      f.file_path = v."filePath" AND
      f.category = v.category AND
      f.created_at >= ${thirtyDaysAgo}
    LEFT JOIN finding_outcomes fo ON f.id = fo.finding_id
    GROUP BY v.repo, v."filePath", v.category
  `);

  for (const row of rows.rows) {
    const key = `${row.repo}|${row.filePath}|${row.category}`;
    const total = Number(row.total) || 0;
    const resolved = Number(row.resolved) || 0;
    const rate = total === 0 ? 0.5 : resolved / total;

    results.set(key, { rate, total, resolved });
  }

  // Fill missing with neutral default
  for (const query of uniqueQueries) {
    const key = buildCacheKey(query);
    if (!results.has(key)) {
      results.set(key, { rate: 0.5, total: 0, resolved: 0 });
    }
  }

  return results;
}


/**
 * Resolution rate cache with three-tier fallback.
 */
export class ResolutionRateCache {
  private requestCache: RequestCache;
  private redis: Redis;
  private config: Required<ResolutionCacheConfig>;

  constructor(redis: Redis, config?: ResolutionCacheConfig) {
    this.requestCache = new RequestCache();
    this.redis = redis;
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  /**
   * Get resolution rates for multiple queries.
   * Fallback chain: in-memory → Redis → DB.
   */
  async getMany(db: Db, queries: ResolutionQuery[]): Promise<Map<string, ResolutionRate>> {
    const thirtyDaysAgo = new Date(Date.now() - THIRTY_DAYS_MS);
    const results = new Map<string, ResolutionRate>();
    const misses: ResolutionQuery[] = [];

    // Tier 1: Check in-memory cache
    for (const query of queries) {
      const key = buildCacheKey(query);
      const cached = this.requestCache.get(key);
      if (cached) {
        results.set(key, cached);
      } else {
        misses.push(query);
      }
    }

    if (misses.length === 0) {
      logger.debug({ cacheHits: queries.length }, "Resolution cache: all hits (memory)");
      return results;
    }

    // Tier 2: Check Redis cache
    const redisMisses: ResolutionQuery[] = [];
    const redisKeys: string[] = [];

    for (const query of misses) {
      const key = buildCacheKey(query);
      redisKeys.push(key);
    }

    // Batch Redis GET
    const redisResults = await Promise.all(redisKeys.map((key) => getFromRedis(this.redis, key)));

    for (let i = 0; i < redisResults.length; i++) {
      const key = redisKeys[i];
      const cached = redisResults[i];
      if (cached) {
        results.set(key, cached);
        this.requestCache.set(key, cached); // populate Tier 1
      } else {
        redisMisses.push(misses[i]);
      }
    }

    if (redisMisses.length === 0) {
      logger.debug({ cacheHits: redisKeys.length, source: "redis" }, "Resolution cache: all hits");
      return results;
    }

    // Tier 3: Batch query database
    const dbResults = await batchQueryFromDb(db, redisMisses, thirtyDaysAgo);

    // Populate caches
    for (const [key, value] of dbResults) {
      results.set(key, value);
      this.requestCache.set(key, value); // Tier 1
      void setInRedis(this.redis, key, value, this.config.redisTtlSeconds); // Tier 2
    }

    logger.info(
      {
        total: queries.length,
        memoryHits: queries.length - misses.length,
        redisHits: misses.length - redisMisses.length,
        dbHits: redisMisses.length,
      },
      "Resolution cache: tier distribution"
    );

    return results;
  }

  async get(db: Db, query: ResolutionQuery): Promise<ResolutionRate> {
    const results = await this.getMany(db, [query]);
    return results.get(buildCacheKey(query)) ?? { rate: 0.5, total: 0, resolved: 0 };
  }

  clear(): void {
    this.requestCache.clear();
  }
}
