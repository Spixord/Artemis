import { InjectionToken } from '@angular/core';
import type { WorkerDefinition } from './worker.types';

export const WORKER_DEFINITIONS = new InjectionToken<readonly WorkerDefinition[]>('ARTEMIS_WORKER_DEFINITIONS', {
    providedIn: 'root',

    factory: () => [
        {
            kind: 'cad',
            maxInstances: 1,
            cancellationGraceMs: 1500,
            terminateOnCancellationTimeout: false,

            create: (): Worker =>
                new Worker(new URL('../../../workers/cad/cad.worker', import.meta.url), {
                    type: 'module',
                    name: 'artemis-cad-worker',
                }),
        },

        {
            kind: 'materialx',
            maxInstances: 1,
            cancellationGraceMs: 1500,
            terminateOnCancellationTimeout: false,
            create: (): Worker =>
                new Worker(new URL('../../../workers/materialx/materialx.worker', import.meta.url), {
                    type: 'module',
                    name: 'artemis-materialx-worker',
                }),
        },
    ],
});
