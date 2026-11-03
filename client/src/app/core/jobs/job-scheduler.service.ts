import { inject, Inject, Injectable, InjectionToken } from '@angular/core';
import { JobCancelledError } from './job-errors';
import { JobPriority } from './job.types';
import type { WorkerKind } from '@core/workers/worker.types';
import { WorkerManagerService } from '@core/workers/worker-manager.service';

export type JobSchedulerConfig = {
    maxConcurrentJobs: number;
};

export const JOB_SCHEDULER_CONFIG = new InjectionToken<JobSchedulerConfig>('ARTEMIS_JOB_SCHEDULER_CONFIG', {
    providedIn: 'root',
    factory: () => ({ maxConcurrentJobs: 1 }),
});

type ScheduledTask<TResult = unknown> = {
    kind: WorkerKind;
    priority: JobPriority;
    sequence: number;
    signal: AbortSignal;
    execute: () => Promise<TResult>;
    onStart: () => void;

    resolve(value: TResult): void;

    reject(error: unknown): void;

    abortListener: () => void;
    started: boolean;
};

/** Priority queue with global and per-worker-kind concurrency limits. */
@Injectable({ providedIn: 'root' })
export class JobSchedulerService {
    private readonly queue: ScheduledTask[] = [];
    private readonly activeByKind = new Map<WorkerKind, number>();
    private activeCount = 0;
    private sequence = 0;
    private readonly maxConcurrentJobs: number;

    private readonly workerManagerService = inject(WorkerManagerService);
    private config = inject(JOB_SCHEDULER_CONFIG);

    constructor(@Inject(JOB_SCHEDULER_CONFIG) config: JobSchedulerConfig) {
        this.maxConcurrentJobs = Math.max(1, Math.floor(config.maxConcurrentJobs));
    }

    schedule<TResult>(options: {
        kind: WorkerKind;
        priority: JobPriority;
        signal: AbortSignal;
        execute: () => Promise<TResult>;
        onStart: () => void;
    }): Promise<TResult> {
        if (options.signal.aborted) {
            return Promise.reject(new JobCancelledError());
        }

        if (this.workerManagerService.getCapacity(options.kind) < 1) {
            return Promise.reject(new Error(`No worker capacity is configured for "${options.kind}".`));
        }

        return new Promise<TResult>((resolve, reject) => {
            const task: ScheduledTask<TResult> = {
                ...options,
                sequence: this.sequence++,
                resolve,
                reject,
                started: false,
                abortListener: () => this.cancelQueuedTask(task),
            };

            options.signal.addEventListener('abort', task.abortListener, { once: true });
            this.queue.push(task as ScheduledTask);
            this.sortQueue();
            this.pump();
        });
    }

    getQueuedCount(): number {
        return this.queue.length;
    }

    getActiveCount(): number {
        return this.activeCount;
    }

    private sortQueue(): void {
        this.queue.sort((a, b) => a.priority - b.priority || a.sequence - b.sequence);
    }

    private pump(): void {
        while (this.activeCount < this.maxConcurrentJobs) {
            const runnableIndex = this.queue.findIndex((task) => {
                const activeForKind = this.activeByKind.get(task.kind) ?? 0;
                return activeForKind < this.workerManagerService.getCapacity(task.kind);
            });

            if (runnableIndex < 0) {
                return;
            }

            const [task] = this.queue.splice(runnableIndex, 1);
            if (!task) {
                return;
            }

            task.signal.removeEventListener('abort', task.abortListener);
            if (task.signal.aborted) {
                task.reject(new JobCancelledError());
                continue;
            }

            task.started = true;
            this.activeCount++;
            this.activeByKind.set(task.kind, (this.activeByKind.get(task.kind) ?? 0) + 1);

            try {
                task.onStart();
            } catch (error) {
                this.release(task.kind);
                task.reject(error);
                continue;
            }

            void Promise.resolve()
                .then(task.execute)
                .then(task.resolve, task.reject)
                .finally(() => {
                    this.release(task.kind);
                    this.pump();
                });
        }
    }

    private cancelQueuedTask(task: ScheduledTask): void {
        if (task.started) {
            return;
        }

        const index = this.queue.indexOf(task);
        if (index < 0) {
            return;
        }

        this.queue.splice(index, 1);
        task.signal.removeEventListener('abort', task.abortListener);
        task.reject(new JobCancelledError());
        this.pump();
    }

    private release(kind: WorkerKind): void {
        this.activeCount = Math.max(0, this.activeCount - 1);
        const next = Math.max(0, (this.activeByKind.get(kind) ?? 1) - 1);
        if (next === 0) {
            this.activeByKind.delete(kind);
        } else {
            this.activeByKind.set(kind, next);
        }
    }
}
