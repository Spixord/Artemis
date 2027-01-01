import type { JobContext, JobProgress } from '@jobs/job.types';

export const WORKER_PROTOCOL_VERSION = 1 as const;

export type WorkerExecuteMessage<TPayload = unknown> = {
    protocolVersion: typeof WORKER_PROTOCOL_VERSION;
    type: 'EXECUTE';
    requestId: string;
    jobId: string;
    taskType: string;
    context: JobContext;
    payload: TPayload;
};

export type WorkerCancelMessage = {
    protocolVersion: typeof WORKER_PROTOCOL_VERSION;
    type: 'CANCEL';
    requestId: string;
    jobId: string;
};

export type WorkerInboundMessage<TPayload = unknown> = WorkerExecuteMessage<TPayload> | WorkerCancelMessage;

export type SerializedWorkerError = {
    code: string;
    name: string;
    message: string;
    retryable: boolean;
};

export type WorkerProgressMessage = {
    protocolVersion: typeof WORKER_PROTOCOL_VERSION;
    type: 'PROGRESS';
    requestId: string;
    jobId: string;
    progress: JobProgress;
};

export type WorkerSuccessMessage<TResult = unknown> = {
    protocolVersion: typeof WORKER_PROTOCOL_VERSION;
    type: 'SUCCESS';
    requestId: string;
    jobId: string;
    result: TResult;
};

export type WorkerErrorMessage = {
    protocolVersion: typeof WORKER_PROTOCOL_VERSION;
    type: 'ERROR';
    requestId: string;
    jobId: string;
    error: SerializedWorkerError;
};

export type WorkerCancelledMessage = {
    protocolVersion: typeof WORKER_PROTOCOL_VERSION;
    type: 'CANCELLED';
    requestId: string;
    jobId: string;
};

export type WorkerOutboundMessage<TResult = unknown> =
    WorkerProgressMessage | WorkerSuccessMessage<TResult> | WorkerErrorMessage | WorkerCancelledMessage;

export function isWorkerOutboundMessage(value: unknown): value is WorkerOutboundMessage {
    if (!value || typeof value !== 'object') {
        return false;
    }

    const message = value as Record<string, unknown>;
    if (message['protocolVersion'] !== WORKER_PROTOCOL_VERSION) {
        return false;
    }
    if (typeof message['requestId'] !== 'string' || typeof message['jobId'] !== 'string') {
        return false;
    }

    switch (message['type']) {
        case 'PROGRESS':
            return !!message['progress'] && typeof message['progress'] === 'object';
        case 'SUCCESS':
            return 'result' in message;
        case 'ERROR':
            return !!message['error'] && typeof message['error'] === 'object';
        case 'CANCELLED':
            return true;
        default:
            return false;
    }
}
