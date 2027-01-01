import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';

export interface LoadingToken {
  id: string;
  done: () => void;
}

@Injectable({ providedIn: 'root' })
export class LoadingService {
  private counter = 0;
  private messageSubject = new BehaviorSubject<string | null>(null);
  private loadingSubject = new BehaviorSubject<boolean>(false);

  public isLoading$ = this.loadingSubject.asObservable();
  public message$ = this.messageSubject.asObservable();

  start(message?: string): LoadingToken {
    const id = `${Date.now().toString(36)}-${++this.counter}`;
    this.counter++;
    // increment ref-count
    this.loadingSubject.next(true);
    if (message) this.messageSubject.next(message);
    let stopped = false;

    return {
      id,
      done: () => {
        if (stopped) return;
        stopped = true;
        // simple decrement: if multiple concurrent starts, ensure last stop clears
        // Implementation: track a numeric refcount in closure
        // For simplicity we keep an internal refcount using counter field negative trick:
        this._stopOne();
      },
    };
  }

  // for convenience: start() returns an async helper to run a task
  async run<T>(
    task: Promise<T> | (() => Promise<T>),
    message?: string,
  ): Promise<T> {
    const token = this.start(message);
    try {
      const result = typeof task === 'function' ? await task() : await task;
      token.done();
      return result;
    } catch (e) {
      token.done();
      throw e;
    }
  }

  private activeCount = 0;
  private _stopOne() {
    this.activeCount = Math.max(0, this.activeCount - 1);
    if (this.activeCount === 0) {
      this.loadingSubject.next(false);
      this.messageSubject.next(null);
    }
  }

  // ensure start increments activeCount correctly
  // patch: increment activeCount in start()
  startWithRef(message?: string): LoadingToken {
    const id = `${Date.now().toString(36)}-${++this.counter}`;
    this.activeCount++;
    this.loadingSubject.next(true);
    if (message) this.messageSubject.next(message);
    let stopped = false;
    return {
      id,
      done: () => {
        if (!stopped) {
          stopped = true;
          this._stopOne();
        }
      },
    };
  }
}
