import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { Redis } from "ioredis";
import { retrieveSimple } from "../../src/memory/retrieval/simple.ts";
import { seedFindings } from "./mocks.ts";
import { getTestDb, getTestPool, startTestContainers, stopTestContainers } from "./test-helpers.ts";

describe("Memory Retrieval Integration", () => {
  let redis: Redis;
  const repo = "mem-test/repo";

  before(async () => {
    await startTestContainers();
    redis = new Redis(process.env.REDIS_URL!);
  });

  after(async () => {
    await redis.quit();
    await stopTestContainers();
  });

  it("retrieveSimple returns findings matching file paths", async () => {
    const pool = getTestPool();
    await pool.query(`DELETE FROM findings WHERE repo = $1`, [repo]);
    await seedFindings(pool, repo, 5);

    const db = getTestDb();
    const context = await retrieveSimple(db, repo, ["src/file-0.ts", "src/file-1.ts"]);

    assert.ok(context.length > 0);
    assert.ok(context.includes("src/file-0.ts"));
    assert.ok(context.includes("src/file-1.ts"));
    assert.ok(context.includes("Past findings"));
  });

  it("retrieveSimple returns empty for no matches", async () => {
    const db = getTestDb();
    const context = await retrieveSimple(db, "nonexistent/repo", ["src/foo.ts"]);

    assert.strictEqual(context, "");
  });

  it("retrieveSimple respects limit", async () => {
    const pool = getTestPool();
    await pool.query(`DELETE FROM findings WHERE repo = $1`, [repo]);
    // Seed more findings than limit
    await pool.query(
      `INSERT INTO findings (repo, pr_id, commit_sha, file_path, line_range_start, line_range_end, category, severity, message, message_hash)
       SELECT $1, 'pr-' || g, 'sha-' || g, 'src/file-' || g || '.ts', g, g, 'bug', 'warning', 'Finding ' || g, md5('Finding ' || g)
       FROM generate_series(1, 10) g`,
      [repo]
    );

    const db = getTestDb();
    const context = await retrieveSimple(db, repo, ["src/file-1.ts"], 3);
    const lines = context.split("\n").filter((l) => l.startsWith("- ["));
    assert.ok(lines.length <= 3);
  });
});
