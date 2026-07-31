export async function asyncPool<T, R>(
  items: readonly T[],
  concurrency: number,
  fn: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  if (concurrency < 1) {
    throw new Error(`concurrency must be >= 1, got ${concurrency}`);
  }

  const results = new Array<R>(items.length);
  const iterator = items.entries();

  const workers = Array.from({ length: concurrency }, async () => {
    for (const [i, item] of iterator) {
      results[i] = await fn(item, i);
    }
  });

  await Promise.all(workers);
  return results;
}
