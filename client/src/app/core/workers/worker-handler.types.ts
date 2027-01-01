import type { JobContext, JobProgress } from '@jobs/job.types';

export type WorkerTaskResult<TResult> = {
    value: TResult;
    /** Transferables contained in value. Ownership moves to the receiving thread. */
    transferables?: Transferable[];
};

export type WorkerTaskContext = {
    jobId: string;
    requestId: string;
    context: JobContext;
    signal: AbortSignal;
    reportProgress(progress: JobProgress): void;
};

export type WorkerTaskHandler<TPayload = unknown, TResult = unknown> = (
    payload: TPayload,
    context: WorkerTaskContext,
) => WorkerTaskResult<TResult> | Promise<WorkerTaskResult<TResult>>;

export type WorkerHandlerMap = Record<string, WorkerTaskHandler<any, any>>;
