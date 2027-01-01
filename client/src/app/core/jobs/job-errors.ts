import type { JobErrorInfo } from './job.types';
import type { SerializedWorkerError } from '@core/workers/worker.protocol';

export class JobCancelledError extends Error {
    constructor(message = 'The job was cancelled.') {
        super(message);
        this.name = 'JobCancelledError';
    }
}

export class StaleJobResultError extends Error {
    constructor(message = 'The result is no longer valid for the current document state.') {
        super(message);
        this.name = 'StaleJobResultError';
    }
}

export class WorkerUnavailableError extends Error {
    constructor(message = 'The requested background worker is unavailable.') {
        super(message);
        this.name = 'WorkerUnavailableError';
    }
}

export class WorkerExecutionError extends Error {
    readonly code: string;
    readonly retryable: boolean;

    constructor(error: SerializedWorkerError) {
        super(error.message);
        this.name = error.name || 'WorkerExecutionError';
        this.code = error.code || 'WORKER_EXECUTION_FAILED';
        this.retryable = error.retryable;
    }
}

export class WorkerProtocolError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'WorkerProtocolError';
    }
}

export function toJobErrorInfo(error: unknown): JobErrorInfo {
    if (error instanceof WorkerExecutionError) {
        return {
            code: error.code,
            name: error.name,
            message: error.message,
            retryable: error.retryable,
        };
    }

    if (error instanceof Error) {
        return {
            code: error.name || 'JOB_FAILED',
            name: error.name || 'Error',
            message: error.message || 'The job failed.',
            retryable: false,
        };
    }

    return {
        code: 'UNKNOWN_ERROR',
        name: 'Error',
        message: String(error),
        retryable: false,
    };
}
