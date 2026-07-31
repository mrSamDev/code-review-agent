// Shared semaphore contract — both in-memory and Redis-backed implementations satisfy this.
export interface SemaphoreContract {
  readonly maxConcurrency: number;
  with<T>(fn: () => Promise<T>): Promise<T>;
}

export class Semaphore implements SemaphoreContract {
  readonly maxConcurrency: number;
  private running = 0;
  private readonly queue: Array<() => void> = [];

  constructor(maxConcurrency: number) {
    this.maxConcurrency = maxConcurrency;
    if (maxConcurrency < 1) {
      throw new Error(`Semaphore maxConcurrency must be >= 1, got ${maxConcurrency}`);
    }
  }

  acquire(): Promise<() => void> {
    if (this.running < this.maxConcurrency) {
      this.running++;
      return Promise.resolve(() => this.release());
    }

    return new Promise<() => void>((resolve) => {
      this.queue.push(() => {
        this.running++;
        resolve(() => this.release());
      });
    });
  }

  private release(): void {
    this.running--;

    if (this.queue.length > 0) {
      const next = this.queue.shift()!;
      next();
    }
  }

  async with<T>(fn: () => Promise<T>): Promise<T> {
    const release = await this.acquire();
    try {
      return await fn();
    } finally {
      release();
    }
  }

  get activeCount(): number {
    return this.running;
  }

  get pendingCount(): number {
    return this.queue.length;
  }
}
