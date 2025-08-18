import { Injectable } from '@angular/core';

export class ResourcePool<T> {
  private pool: T[] = [];
  private readonly maxPoolSize: number;
  private readonly createFn: () => T;
  private readonly resetFn?: (item: T) => void;
  private readonly disposeFn?: (item: T) => void;

  constructor(
    createFn: () => T,
    maxPoolSize: number = 50,
    resetFn?: (item: T) => void,
    disposeFn?: (item: T) => void,
  ) {
    this.createFn = createFn;
    this.maxPoolSize = maxPoolSize;
    this.resetFn = resetFn;
    this.disposeFn = disposeFn;
  }

  acquire(): T {
    const item = this.pool.pop();
    if (item) {
      this.resetFn?.(item);
      return item;
    }
    return this.createFn();
  }

  release(item: T): void {
    if (this.pool.length < this.maxPoolSize) {
      this.pool.push(item);
    } else {
      this.disposeFn?.(item);
    }
  }

  dispose(): void {
    this.pool.forEach((item) => this.disposeFn?.(item));
    this.pool.length = 0;
  }

  get poolSize(): number {
    return this.pool.length;
  }
}

@Injectable({
  providedIn: 'root',
})
export class ResourcePoolService {
  private pools = new Map<string, ResourcePool<any>>();

  createPool<T>(
    name: string,
    createFn: () => T,
    maxPoolSize: number = 50,
    resetFn?: (item: T) => void,
    disposeFn?: (item: T) => void,
  ): ResourcePool<T> {
    const pool = new ResourcePool(createFn, maxPoolSize, resetFn, disposeFn);
    this.pools.set(name, pool);
    return pool;
  }

  getPool<T>(name: string): ResourcePool<T> | undefined {
    return this.pools.get(name);
  }

  disposePool(name: string): void {
    const pool = this.pools.get(name);
    if (pool) {
      pool.dispose();
      this.pools.delete(name);
    }
  }

  disposeAllPools(): void {
    this.pools.forEach((pool) => pool.dispose());
    this.pools.clear();
  }
}
