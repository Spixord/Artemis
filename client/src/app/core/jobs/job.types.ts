import type { WorkerKind } from '@core/workers/worker.types';

export type JobStatus = 'QUEUED' | 'RUNNING' | 'FINALIZING' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED' | 'DISCARDED';

export type JobUiMode = 'BLOCK_TAB' | 'BACKGROUND';

/** Lower values run first. FIFO is preserved within the same priority. */
export enum JobPriority {
    INTERACTIVE = 0,
    NORMAL = 10,
    BACKGROUND = 20,
}

/** Stable ownership identifiers. Do not use the active-tab index here. */
export type JobContext = {
    workspaceId?: string;
    tabId?: string;
    documentId?: string;
    documentVersion?: number;
    /** Increment when the target tab/document lifecycle is replaced. */
    generation?: number;
};

export type JobProgress = {
    phase: string;
    message?: string;
    completed?: number;
    total?: number;
    /** Omit when progress is indeterminate. */
    percentage?: number;
};

export type JobErrorInfo = {
    code: string;
    name: string;
    message: string;
    retryable: boolean;
};

/** Public, serializable job state. Payloads and callbacks are deliberately excluded. */
export type JobRecord = {
    id: string;
    type: string;
    worker: WorkerKind;
    label: string;
    description?: string;
    context: JobContext;
    status: JobStatus;
    uiMode: JobUiMode;
    priority: JobPriority;
    cancellable: boolean;
    progress?: JobProgress;
    error?: JobErrorInfo;
    createdAt: number;
    startedAt?: number;
    completedAt?: number;
};

export type JobTabState = {
    isBusy: boolean;
    activeJobCount: number;
    blockingJobs: readonly JobRecord[];
    backgroundJobs: readonly JobRecord[];
};

export type JobHandle<TResult> = {
    readonly id: string;
    readonly result: Promise<TResult>;
    cancel(): void;
};

export type JobFinalizeContext = {
    jobId: string;
    context: JobContext;
    signal: AbortSignal;
};

export type JobSubmission<TPayload, TResult> = {
    /** Operation key understood by the selected worker, e.g. CAD_STEP_IMPORT. */
    type: string;
    worker: WorkerKind;
    label: string;
    description?: string;
    context: JobContext;
    payload: TPayload;
    /** Lower priority numbers run first. */
    priority?: JobPriority;
    /** BLOCK_TAB contributes to the tab's blocking overlay. */
    uiMode?: JobUiMode;
    cancellable?: boolean;
    /** Optional transfer list. Transferred buffers become detached in this thread. */
    transfer?: Transferable[];
    /** Reject stale results before calling finalize. */
    canCommit?: (result: TResult, execution: JobFinalizeContext) => boolean | Promise<boolean>;
    /** Main-thread integration/commit. Keep this short or batch its work. */
    finalize?: (result: TResult, execution: JobFinalizeContext) => void | Promise<void>;
};

export const ACTIVE_JOB_STATUSES: ReadonlySet<JobStatus> = new Set(['QUEUED', 'RUNNING', 'FINALIZING']);

export const EMPTY_TAB_JOB_STATE: JobTabState = Object.freeze({
    isBusy: false,
    activeJobCount: 0,
    blockingJobs: Object.freeze([]),
    backgroundJobs: Object.freeze([]),
});
