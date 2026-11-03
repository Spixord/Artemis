import { Inject, Injectable, OnDestroy } from '@angular/core';
import { JobCancelledError, WorkerExecutionError, WorkerProtocolError, WorkerUnavailableError } from '@jobs/job-errors';
import type { JobProgress } from '@jobs/job.types';
import { isWorkerOutboundMessage, type WorkerExecuteMessage, type WorkerOutboundMessage } from './worker.protocol';
import { WORKER_DEFINITIONS } from './worker-definitions';
import type { WorkerDefinition, WorkerKind } from './worker.types';

type PendingExecution<TResult = unknown> = {
    requestId: string;
    jobId: string;
    signal: AbortSignal;
    resolve(value: TResult): void;
    reject(error: unknown): void;
    onProgress(progress: JobProgress): void;
    abortListener: () => void;
    cancellationTimer?: ReturnType<typeof setTimeout>;
};

type WorkerSlot = {
    definition: WorkerDefinition;
    worker: Worker | null;
    busy: boolean;
    pending?: PendingExecution;
};

@Injectable({ providedIn: 'root' })
export class WorkerManagerService implements OnDestroy {
    private readonly pools = new Map<WorkerKind, WorkerSlot[]>();
    private readonly definitions = new Map<WorkerKind, WorkerDefinition>();

    constructor(@Inject(WORKER_DEFINITIONS) definitions: readonly WorkerDefinition[]) {
        for (const definition of definitions) {
            if (this.definitions.has(definition.kind)) {
                throw new Error(`Duplicate worker definition: ${definition.kind}`);
            }
            if (!Number.isInteger(definition.maxInstances) || definition.maxInstances < 1) {
                throw new Error(`Invalid maxInstances for worker: ${definition.kind}`);
            }

            this.definitions.set(definition.kind, definition);
            this.pools.set(
                definition.kind,
                Array.from({ length: definition.maxInstances }, () => ({
                    definition,
                    worker: null,
                    busy: false,
                })),
            );
        }
    }

    getCapacity(kind: WorkerKind): number {
        return this.pools.get(kind)?.length ?? 0;
    }

    getSupportedKinds(): readonly WorkerKind[] {
        return [...this.definitions.keys()];
    }

    execute<TPayload, TResult>(
        kind: WorkerKind,
        request: WorkerExecuteMessage<TPayload>,
        options: {
            signal: AbortSignal;
            transfer?: Transferable[];
            onProgress: (progress: JobProgress) => void;
        },
    ): Promise<TResult> {
        if (typeof Worker === 'undefined') {
            return Promise.reject(new WorkerUnavailableError('Web Workers are not available in this environment.'));
        }

        if (options.signal.aborted) {
            return Promise.reject(new JobCancelledError());
        }

        const pool = this.pools.get(kind);
        if (!pool) {
            return Promise.reject(new WorkerUnavailableError(`No worker is registered for "${kind}".`));
        }

        const slot = pool.find((candidate) => !candidate.busy);
        if (!slot) {
            return Promise.reject(new WorkerUnavailableError(`No idle "${kind}" worker slot is available.`));
        }

        let worker: Worker;
        try {
            worker = this.ensureWorker(slot);
        } catch (error) {
            return Promise.reject(error);
        }

        slot.busy = true;

        return new Promise<TResult>((resolve, reject) => {
            const pending: PendingExecution<TResult> = {
                requestId: request.requestId,
                jobId: request.jobId,
                signal: options.signal,
                resolve,
                reject,
                onProgress: options.onProgress,
                abortListener: () => this.requestCancellation(slot),
            };

            slot.pending = pending as PendingExecution;
            options.signal.addEventListener('abort', pending.abortListener, { once: true });

            try {
                worker.postMessage(request, options.transfer ?? []);
            } catch (error) {
                this.finishSlot(slot, undefined, error);
                return;
            }

            // Cover the small race between the preflight check and listener registration.
            if (options.signal.aborted) {
                this.requestCancellation(slot);
            }
        });
    }

    terminateAll(): void {
        for (const pool of this.pools.values()) {
            for (const slot of pool) {
                this.resetSlot(slot, new WorkerUnavailableError('Worker infrastructure is shutting down.'));
            }
        }
    }

    ngOnDestroy(): void {
        this.terminateAll();
    }

    private ensureWorker(slot: WorkerSlot): Worker {
        if (slot.worker) {
            return slot.worker;
        }

        let worker: Worker;
        try {
            worker = slot.definition.create();
        } catch (error) {
            throw new WorkerUnavailableError(
                `Could not create ${slot.definition.kind} worker: ${error instanceof Error ? error.message : String(error)}`,
            );
        }

        worker.onmessage = (event: MessageEvent<unknown>) => this.handleMessage(slot, event.data);
        worker.onerror = (event) => {
            event.preventDefault();
            this.resetSlot(
                slot,
                new WorkerUnavailableError(
                    `${slot.definition.kind} worker crashed: ${event.message || 'Unknown worker error.'}`,
                ),
            );
        };
        worker.onmessageerror = () => {
            this.resetSlot(
                slot,
                new WorkerProtocolError(`${slot.definition.kind} worker returned an unreadable message.`),
            );
        };

        slot.worker = worker;
        return worker;
    }

    private handleMessage(slot: WorkerSlot, value: unknown): void {
        const pending = slot.pending;
        if (!pending) {
            return;
        }

        if (!isWorkerOutboundMessage(value)) {
            this.resetSlot(slot, new WorkerProtocolError('Worker returned a message with an invalid protocol.'));
            return;
        }

        const message = value as WorkerOutboundMessage;
        if (message.requestId !== pending.requestId || message.jobId !== pending.jobId) {
            // Ignore delayed messages from a prior request rather than applying them to a new job.
            return;
        }

        switch (message.type) {
            case 'PROGRESS':
                try {
                    pending.onProgress(message.progress);
                } catch {
                    // UI observers must not destabilize worker execution.
                }
                return;

            case 'SUCCESS':
                if (pending.signal.aborted) {
                    this.finishSlot(slot, undefined, new JobCancelledError());
                } else {
                    this.finishSlot(slot, message.result);
                }
                return;

            case 'ERROR':
                this.finishSlot(slot, undefined, new WorkerExecutionError(message.error));
                return;

            case 'CANCELLED':
                this.finishSlot(slot, undefined, new JobCancelledError());
                return;
        }
    }

    private requestCancellation(slot: WorkerSlot): void {
        const pending = slot.pending;
        const worker = slot.worker;
        if (!pending || !worker || pending.cancellationTimer) {
            return;
        }

        try {
            worker.postMessage({
                protocolVersion: 1,
                type: 'CANCEL',
                requestId: pending.requestId,
                jobId: pending.jobId,
            });
        } catch {
            this.resetSlot(slot, new JobCancelledError());
            return;
        }

        if (slot.definition.terminateOnCancellationTimeout === false) {
            return;
        }

        const graceMs = slot.definition.cancellationGraceMs ?? 750;

        pending.cancellationTimer = setTimeout(() => {
            this.resetSlot(slot, new JobCancelledError());
        }, graceMs);
    }

    private finishSlot(slot: WorkerSlot, result?: unknown, error?: unknown): void {
        const pending = slot.pending;
        if (!pending) {
            return;
        }

        slot.pending = undefined;
        slot.busy = false;
        this.cleanupPending(pending);

        if (error !== undefined) {
            pending.reject(error);
        } else {
            pending.resolve(result);
        }
    }

    private resetSlot(slot: WorkerSlot, error: unknown): void {
        const worker = slot.worker;
        slot.worker = null;
        if (worker) {
            worker.onmessage = null;
            worker.onerror = null;
            worker.onmessageerror = null;
            worker.terminate();
        }

        const pending = slot.pending;
        slot.pending = undefined;
        slot.busy = false;

        if (pending) {
            this.cleanupPending(pending);
            pending.reject(error);
        }
    }

    private cleanupPending(pending: PendingExecution): void {
        if (pending.cancellationTimer) {
            clearTimeout(pending.cancellationTimer);
        }
        pending.signal.removeEventListener('abort', pending.abortListener);
    }
}
