import { inject, Injectable } from '@angular/core';
import { WasmLoaderService } from '@services/core/wasm-loader.service';
import { NONE } from '@core/domains/node-graph/types/node-graph.types';

@Injectable({ providedIn: 'root' })
export class OutlineEffectService {
    private readonly wasmLoaderService = inject(WasmLoaderService);

    setSelectedHandle(handle: number): void {
        try {
            this.wasmLoaderService.setSelectedHandle(handle);

            this.wasmLoaderService.setOutlineParams(
                handle !== NONE ? 2 : 0,
                0.4,
                0.631,
                1.0,
                handle !== NONE ? 1.0 : 0.0,
            );
        } catch {
            /* wasm not ready */
        }
    }
}
