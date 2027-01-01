import { Injectable } from '@angular/core';
import type { ArtemisEngineInstance } from './wasm-module.types';
import { trace } from '@core/domains/node-graph/services/trace';

type Method = Exclude<Extract<keyof ArtemisEngineInstance, string>, 'free'>;
type Pending = { resolve(value: any): void; reject(error: unknown): void };

@Injectable({ providedIn: 'root' })
export class EngineClientService {
    private readonly worker = new Worker(new URL('../../../../../workers/engine/engine.worker', import.meta.url), {
        type: 'module',
        name: 'artemis-engine-worker',
    });
    private readonly pending = new Map<number, Pending>();
    private nextId = 0;

    constructor() {
        this.worker.onmessage = ({ data }): void => {
            const request = this.pending.get(data.id);
            this.pending.delete(data.id);
            if ('error' in data) {
                request?.reject(data.error);
            } else {
                request?.resolve(data.result);
            }
        };
        this.worker.onerror = (event): void => {
            this.pending.forEach((request) => request.reject(new Error(event.message)));
            this.pending.clear();
        };
    }

    call<M extends Method>(
        method: M,
        args: Parameters<ArtemisEngineInstance[M]>,
        transfer: Transferable[] = [],
    ): Promise<ReturnType<ArtemisEngineInstance[M]>> {
        return trace(
            `worker:${method}`,
            new Promise((resolve, reject) => {
                const id = this.nextId++;
                this.pending.set(id, { resolve, reject });
                this.worker.postMessage({ id, method, args }, transfer);
            }),
        );
    }
}
