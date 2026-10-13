import { inject, Injectable } from '@angular/core';
import { NONE } from '@core/domains/node-graph/types/node-graph.types';
import { WasmSelectionApiService } from '@services/core/wasm/api/wasm-selection-api.service';

@Injectable({ providedIn: 'root' })
export class OutlineEffectService {
    private readonly wasmSelectionApiService = inject(WasmSelectionApiService);

    setSelectedHandle(handle: number): void {
        try {
            this.wasmSelectionApiService.setOutlineParams(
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
