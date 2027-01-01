import { computed, inject, Injectable, OnDestroy, signal } from '@angular/core';
import { JobCancelledError, StaleJobResultError, toJobErrorInfo } from './job-errors';
import {
    ACTIVE_JOB_STATUSES,
    EMPTY_TAB_JOB_STATE,
    type JobContext,
    type JobFinalizeContext,
    type JobHandle,
    JobPriority,
    type JobRecord,
    type JobSubmission,
    type JobTabState,
} from './job.types';
import { JobSchedulerService } from './job-scheduler.service';
import { WorkerManagerService } from '@core/workers/worker-manager.service';
import { WORKER_PROTOCOL_VERSION, type WorkerExecuteMessage } from '@core/workers/worker.protocol';

const MAX_TERMINAL_JOB_HISTORY = 200;

@Injectable({ providedIn: 'root' })
export class JobManagerService implements OnDestroy {
    private readonly jobSchedulerService = inject(JobSchedulerService);
    private readonly workerManagerService = inject(WorkerManagerService);

    private readonly recordsSignal = signal<ReadonlyMap<string, JobRecord>>(new Map());
    private readonly controllers = new Map<string, AbortController>();

    readonly jobs = computed(() => [...this.recordsSignal().values()].sort((a, b) => a.createdAt - b.createdAt));

    readonly tabStates = computed(() => this.buildTabStates(this.recordsSignal()));

    constructor() {}

    submit<TPayload, TResult>(submission: JobSubmission<TPayload, TResult>): JobHandle<TResult> {
        const id = createId('job');
        const requestId = createId('request');
        const controller = new AbortController();
        const now = Date.now();

        const record: JobRecord = {
            id,
            type: submission.type,
            worker: submission.worker,
            label: submission.label,
            description: submission.description,
            context: { ...submission.context },
            status: 'QUEUED',
            uiMode: submission.uiMode ?? 'BLOCK_TAB',
            priority: submission.priority ?? JobPriority.NORMAL,
            cancellable: submission.cancellable ?? true,
            createdAt: now,
        };

        this.controllers.set(id, controller);
        this.insertRecord(record);

        const result = this.executeJob(id, requestId, submission, controller).finally(() =>
            this.controllers.delete(id),
        );

        return {
            id,
            result,
            cancel: () => this.cancel(id),
        };
    }

    getJob(jobId: string): JobRecord | undefined {
        return this.recordsSignal().get(jobId);
    }

    getJobsForTab(tabId: string): readonly JobRecord[] {
        return this.jobs().filter((job) => job.context.tabId === tabId);
    }

    getTabState(tabId: string): JobTabState {
        return this.tabStates().get(tabId) ?? EMPTY_TAB_JOB_STATE;
    }

    cancel(jobId: string): void {
        const record = this.getJob(jobId);
        if (!record || !record.cancellable || !ACTIVE_JOB_STATUSES.has(record.status)) {
            return;
        }
        this.controllers.get(jobId)?.abort();
    }

    cancelByTab(tabId: string): void {
        for (const job of this.getJobsForTab(tabId)) {
            this.cancel(job.id);
        }
    }

    cancelByWorkspace(workspaceId: string): void {
        for (const job of this.jobs()) {
            if (job.context.workspaceId === workspaceId) {
                this.cancel(job.id);
            }
        }
    }

    cancelAll(): void {
        for (const [jobId] of this.controllers) {
            this.cancel(jobId);
        }
    }

    clearTerminalJobs(): void {
        this.recordsSignal.update((current) => {
            const next = new Map(current);
            for (const [id, record] of next) {
                if (!ACTIVE_JOB_STATUSES.has(record.status)) {
                    next.delete(id);
                }
            }
            return next;
        });
    }

    ngOnDestroy(): void {
        this.cancelAll();
    }

    private async executeJob<TPayload, TResult>(
        jobId: string,
        requestId: string,
        submission: JobSubmission<TPayload, TResult>,
        controller: AbortController,
    ): Promise<TResult> {
        const request: WorkerExecuteMessage<TPayload> = {
            protocolVersion: WORKER_PROTOCOL_VERSION,
            type: 'EXECUTE',
            requestId,
            jobId,
            taskType: submission.type,
            context: { ...submission.context },
            payload: submission.payload,
        };

        try {
            const result = await this.jobSchedulerService.schedule<TResult>({
                kind: submission.worker,
                priority: submission.priority ?? JobPriority.NORMAL,
                signal: controller.signal,
                onStart: () =>
                    this.patchRecord(jobId, {
                        status: 'RUNNING',
                        startedAt: Date.now(),
                    }),
                execute: () =>
                    this.workerManagerService.execute<TPayload, TResult>(submission.worker, request, {
                        signal: controller.signal,
                        transfer: submission.transfer,
                        onProgress: (progress) => this.patchRecord(jobId, { progress }),
                    }),
            });

            if (controller.signal.aborted) {
                throw new JobCancelledError();
            }

            this.patchRecord(jobId, {
                status: 'FINALIZING',
                progress: { phase: 'FINALIZING', message: 'Applying result' },
            });

            const finalizeContext: JobFinalizeContext = {
                jobId,
                context: { ...submission.context },
                signal: controller.signal,
            };

            if (submission.canCommit && !(await submission.canCommit(result, finalizeContext))) {
                throw new StaleJobResultError();
            }

            if (controller.signal.aborted) {
                throw new JobCancelledError();
            }

            await submission.finalize?.(result, finalizeContext);

            if (controller.signal.aborted) {
                throw new JobCancelledError();
            }

            this.patchRecord(jobId, {
                status: 'SUCCEEDED',
                completedAt: Date.now(),
                progress: { phase: 'COMPLETE', percentage: 100 },
                error: undefined,
            });

            return result;
        } catch (error) {
            if (error instanceof StaleJobResultError) {
                this.patchRecord(jobId, {
                    status: 'DISCARDED',
                    completedAt: Date.now(),
                    error: toJobErrorInfo(error),
                });
            } else if (controller.signal.aborted || error instanceof JobCancelledError) {
                this.patchRecord(jobId, {
                    status: 'CANCELLED',
                    completedAt: Date.now(),
                    error: undefined,
                });
            } else {
                this.patchRecord(jobId, {
                    status: 'FAILED',
                    completedAt: Date.now(),
                    error: toJobErrorInfo(error),
                });
            }

            throw error;
        }
    }

    private insertRecord(record: JobRecord): void {
        this.recordsSignal.update((current) => {
            const next = new Map(current);
            next.set(record.id, record);
            return next;
        });
    }

    private patchRecord(jobId: string, patch: Partial<JobRecord>): void {
        this.recordsSignal.update((current) => {
            const existing = current.get(jobId);
            if (!existing) {
                return current;
            }

            const next = new Map(current);
            next.set(jobId, { ...existing, ...patch });
            return next;
        });

        this.pruneTerminalHistory();
    }

    private pruneTerminalHistory(): void {
        this.recordsSignal.update((current) => {
            const terminal = [...current.values()]
                .filter((record) => !ACTIVE_JOB_STATUSES.has(record.status))
                .sort((a, b) => a.createdAt - b.createdAt);

            if (terminal.length <= MAX_TERMINAL_JOB_HISTORY) {
                return current;
            }

            const removeCount = terminal.length - MAX_TERMINAL_JOB_HISTORY;
            const next = new Map(current);
            for (const record of terminal.slice(0, removeCount)) {
                next.delete(record.id);
            }
            return next;
        });
    }

    private buildTabStates(records: ReadonlyMap<string, JobRecord>): ReadonlyMap<string, JobTabState> {
        const mutable = new Map<string, { blocking: JobRecord[]; background: JobRecord[] }>();

        for (const record of records.values()) {
            if (!record.context.tabId || !ACTIVE_JOB_STATUSES.has(record.status)) {
                continue;
            }

            let state = mutable.get(record.context.tabId);
            if (!state) {
                state = { blocking: [], background: [] };
                mutable.set(record.context.tabId, state);
            }

            if (record.uiMode === 'BLOCK_TAB') {
                state.blocking.push(record);
            } else {
                state.background.push(record);
            }
        }

        const result = new Map<string, JobTabState>();
        for (const [tabId, state] of mutable) {
            state.blocking.sort((a, b) => a.createdAt - b.createdAt);
            state.background.sort((a, b) => a.createdAt - b.createdAt);
            result.set(tabId, {
                isBusy: state.blocking.length > 0,
                activeJobCount: state.blocking.length + state.background.length,
                blockingJobs: state.blocking,
                backgroundJobs: state.background,
            });
        }

        return result;
    }
}

function createId(prefix: string): string {
    const randomId = globalThis.crypto?.randomUUID?.();
    if (randomId) {
        return `${prefix}-${randomId}`;
    }
    return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}
