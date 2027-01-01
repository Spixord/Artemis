/// <reference lib="webworker" />

import { WORKER_PROTOCOL_VERSION, type WorkerInboundMessage, type WorkerOutboundMessage } from './worker.protocol';
import type { WorkerHandlerMap } from './worker-handler.types';
import type { JobProgress } from '@jobs/job.types';

const workerScope = self as unknown as DedicatedWorkerGlobalScope;

/** Install the common message lifecycle in a dedicated module worker. */
export function installWorkerHost(handlers: WorkerHandlerMap): void {
    const controllers = new Map<string, AbortController>();

    workerScope.addEventListener('message', (event: MessageEvent<WorkerInboundMessage>) => {
        const message = event.data;
        if (!message || message.protocolVersion !== WORKER_PROTOCOL_VERSION) {
            return;
        }

        if (message.type === 'CANCEL') {
            controllers.get(message.jobId)?.abort();
            return;
        }

        if (message.type === 'EXECUTE') {
            void execute(message);
        }
    });

    async function execute(message: Extract<WorkerInboundMessage, { type: 'EXECUTE' }>): Promise<void> {
        const handler = handlers[message.taskType];

        if (!handler) {
            post({
                protocolVersion: WORKER_PROTOCOL_VERSION,
                type: 'ERROR',
                requestId: message.requestId,
                jobId: message.jobId,
                error: {
                    code: 'UNSUPPORTED_WORKER_TASK',
                    name: 'UnsupportedWorkerTaskError',
                    message: `Worker does not support task "${message.taskType}".`,
                    retryable: false,
                },
            });
            return;
        }

        if (controllers.has(message.jobId)) {
            return;
        }

        const controller = new AbortController();
        controllers.set(message.jobId, controller);

        let lastProgressAt = 0;
        let lastProgressPhase = '';

        const reportProgress = (progress: JobProgress): void => {
            const now = Date.now();
            const isPhaseChange = progress.phase !== lastProgressPhase;
            const isComplete = progress.percentage !== undefined && progress.percentage >= 100;

            // Cap routine progress traffic at roughly 10 messages/second per job.
            if (!isPhaseChange && !isComplete && now - lastProgressAt < 100) {
                return;
            }

            lastProgressAt = now;
            lastProgressPhase = progress.phase;
            post({
                protocolVersion: WORKER_PROTOCOL_VERSION,
                type: 'PROGRESS',
                requestId: message.requestId,
                jobId: message.jobId,
                progress: sanitizeProgress(progress),
            });
        };

        try {
            const output = await handler(message.payload, {
                jobId: message.jobId,
                requestId: message.requestId,
                context: message.context,
                signal: controller.signal,
                reportProgress,
            });

            if (controller.signal.aborted) {
                postCancelled(message.requestId, message.jobId);
                return;
            }

            const response: WorkerOutboundMessage = {
                protocolVersion: WORKER_PROTOCOL_VERSION,
                type: 'SUCCESS',
                requestId: message.requestId,
                jobId: message.jobId,
                result: output.value,
            };
            post(response, output.transferables ?? []);
        } catch (error) {
            if (controller.signal.aborted || isAbortError(error)) {
                postCancelled(message.requestId, message.jobId);
            } else {
                post({
                    protocolVersion: WORKER_PROTOCOL_VERSION,
                    type: 'ERROR',
                    requestId: message.requestId,
                    jobId: message.jobId,
                    error: serializeError(error),
                });
            }
        } finally {
            controllers.delete(message.jobId);
        }
    }
}

function post(message: WorkerOutboundMessage, transferables: Transferable[] = []): void {
    workerScope.postMessage(message, transferables);
}

function postCancelled(requestId: string, jobId: string): void {
    post({
        protocolVersion: WORKER_PROTOCOL_VERSION,
        type: 'CANCELLED',
        requestId,
        jobId,
    });
}

function isAbortError(error: unknown): boolean {
    return error instanceof Error && error.name === 'AbortError';
}

function serializeError(error: unknown) {
    if (error instanceof Error) {
        return {
            code: 'WORKER_TASK_FAILED',
            name: error.name || 'Error',
            message: error.message || 'Worker task failed.',
            retryable: false,
        };
    }

    return {
        code: 'WORKER_TASK_FAILED',
        name: 'Error',
        message: String(error),
        retryable: false,
    };
}

function sanitizeProgress(progress: JobProgress): JobProgress {
    const clean: JobProgress = { phase: String(progress.phase || 'Working') };

    if (progress.message !== undefined) {
        clean.message = String(progress.message);
    }
    if (Number.isFinite(progress.completed)) {
        clean.completed = Math.max(0, progress.completed!);
    }
    if (Number.isFinite(progress.total)) {
        clean.total = Math.max(0, progress.total!);
    }
    if (Number.isFinite(progress.percentage)) {
        clean.percentage = Math.min(100, Math.max(0, progress.percentage!));
    }

    return clean;
}
