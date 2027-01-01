import { inject, Injectable, signal } from '@angular/core';
import { MaterialXWorkerClient } from '@core/domains/materialx/services/materialx-worker-client.service';
import { MX_TASK, MxInitResult, MxNodeDefDto } from '@workers/materialx/materialx-worker.types';
import { JobContext } from '@jobs/job.types';

@Injectable({
    providedIn: 'root',
})
export class MaterialXWasmService {
    private readonly client = inject(MaterialXWorkerClient);
    private initPromise: Promise<MxInitResult> | null = null;
    readonly ready = signal(false);
    nodeDefs: MxNodeDefDto[] = [];

    initialize(context: JobContext = {}): Promise<MxInitResult> {
        return (this.initPromise ??= this.client
            .run<void, MxInitResult>(MX_TASK.INIT, undefined as void, {
                label: 'Initializing MaterialX',
                context,
                uiMode: 'BLOCK_TAB',
            })
            .then((r) => {
                this.nodeDefs = r.nodeDefs;
                this.ready.set(true);
                return r;
            })
            .catch((e) => {
                this.initPromise = null;
                throw e;
            }));
    }
}
