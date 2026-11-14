import { MX_TASK, MxGraphOp } from '@workers/materialx/materialx-worker.types';
import { JobContext, JobPriority, JobUiMode } from '@jobs/job.types';
import { JobManagerService } from '@jobs/job-manager.service';
import { inject, Injectable } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class MaterialXWorkerClient {
    private readonly jobs = inject(JobManagerService);
    private readonly pendingValues = new Map<string, Extract<MxGraphOp, { op: 'setValue' }>>();
    private inFlight = 0;

    run<P, R>(
        type: string,
        payload: P,
        opts: {
            label: string;
            cancellable?: boolean;
            canCommit?: (r: R) => boolean;
            context?: JobContext;
            uiMode?: JobUiMode;
        } = { label: 'MaterialX' },
    ): Promise<R> {
        this.submitPending();
        return this.jobs.submit<P, R>({
            type,
            worker: 'materialx',
            label: opts.label,
            payload,
            context: { workspaceId: 'materialx', ...opts.context },
            uiMode: opts.uiMode ?? 'BACKGROUND',
            priority: JobPriority.NORMAL,
            cancellable: opts.cancellable ?? false,
            canCommit: opts.canCommit,
        }).result;
    }

    setInputValue(
        nodeId: number,
        inputName: string,
        type: string,
        value: unknown,
        ctx: { parentNodeId: number | null; nodeName: string },
    ): void {
        this.pendingValues.set(`${nodeId}:${inputName}`, { op: 'setValue', nodeId, inputName, type, value, ctx });
    }

    private submitPending(): void {
        if (!this.pendingValues.size) {
            return;
        }
        const ops = [...this.pendingValues.values()];
        this.pendingValues.clear();
        this.inFlight++;
        this.jobs
            .submit({
                type: MX_TASK.GRAPH_OP,
                worker: 'materialx',
                label: 'Update values',
                payload: { ops },
                context: { workspaceId: 'materialx' },
                uiMode: 'BACKGROUND',
                cancellable: false,
            })
            .result.catch((e) => console.error('[MaterialX] value update failed', e))
            .finally(() => {
                this.inFlight--;
                if (this.inFlight === 0) {
                    this.submitPending();
                }
            });
    }
}
