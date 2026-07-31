import { getConfig } from "@/config";
import type { Db } from "@/db/client";
import { callOllama, contentHash } from "@/memory/semantic/embed-api";
import { embeddingCacheHitsTotal } from "@/observability/metrics";
import * as embeddingsQuery from "@/query/embeddings";

class LRUCacheEntry<V> {
  value: V;
  key: string;
  prev: LRUCacheEntry<V> | null = null;
  next: LRUCacheEntry<V> | null = null;

  constructor(key: string, value: V) {
    this.key = key;
    this.value = value;
  }
}

class LRUCache<V> {
  private capacity: number;
  private map: Map<string, LRUCacheEntry<V>> = new Map();
  private head: LRUCacheEntry<V> | null = null;
  private tail: LRUCacheEntry<V> | null = null;

  constructor(capacity: number) {
    this.capacity = capacity;
  }

  get(key: string): V | undefined {
    const entry = this.map.get(key);
    if (!entry) return undefined;
    this.moveToHead(entry);
    return entry.value;
  }

  set(key: string, value: V): void {
    const existing = this.map.get(key);
    if (existing) {
      existing.value = value;
      this.moveToHead(existing);
      return;
    }

    const entry = new LRUCacheEntry(key, value);
    this.map.set(key, entry);
    this.addToHead(entry);

    if (this.map.size > this.capacity) {
      this.removeTail();
    }
  }

  private addToHead(entry: LRUCacheEntry<V>): void {
    entry.next = this.head;
    entry.prev = null;
    if (this.head) this.head.prev = entry;
    this.head = entry;
    if (!this.tail) this.tail = entry;
  }

  private removeTail(): void {
    if (!this.tail) return;
    this.map.delete(this.tail.key);
    this.tail = this.tail.prev;
    if (this.tail) this.tail.next = null;
  }

  private moveToHead(entry: LRUCacheEntry<V>): void {
    if (entry === this.head) return;
    if (entry.prev) entry.prev.next = entry.next;
    if (entry.next) entry.next.prev = entry.prev;
    if (entry === this.tail) this.tail = entry.prev;
    entry.prev = null;
    entry.next = this.head;
    if (this.head) this.head.prev = entry;
    this.head = entry;
  }
}

const memoryCache = new LRUCache<number[]>(1000);

export async function embedText(db: Db, text: string, model?: string): Promise<number[]> {
  model = model ?? getConfig().CURRENT_EMBEDDING_MODEL;
  const hash = contentHash(text);
  const cacheKey = `${model}:${hash}`;

  // Tier 1: In-memory LRU cache
  const cached = memoryCache.get(cacheKey);
  if (cached) {
    embeddingCacheHitsTotal.inc({ tier: "memory" });
    return cached;
  }

  // Tier 2: Database embedding cache
  const cachedRow = await embeddingsQuery.getEmbeddingByHashModel(db, hash, model);

  if (cachedRow) {
    const embedding = Array.from(cachedRow.embedding);
    await embeddingsQuery.updateEmbeddingLastAccessed(db, cachedRow.id);
    memoryCache.set(cacheKey, embedding);
    embeddingCacheHitsTotal.inc({ tier: "db" });
    return embedding;
  }

  // Tier 3: Call Ollama
  embeddingCacheHitsTotal.inc({ tier: "miss" });
  const embedding = await callOllama(text, model);

  await embeddingsQuery.insertEmbedding(db, { contentHash: hash, model, embedding });

  memoryCache.set(cacheKey, embedding);
  return embedding;
}
