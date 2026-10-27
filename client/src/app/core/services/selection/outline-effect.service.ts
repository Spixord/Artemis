import { inject, Injectable } from '@angular/core';
import { NONE } from '@core/domains/node-graph/types/node-graph.types';
import { WasmSelectionApiService } from '@services/core/wasm/api/wasm-selection-api.service';

const OUTLINE_MODE = {
    disabled: 0,
    selected: 2
} as const;

const SELECTION_COLOR = {
    r: 1.0,
    g: 213 / 255,
    b: 0.0
} as const;

@Injectable({ providedIn: 'root' })
export class OutlineEffectService {
    private readonly wasmSelectionApiService =
        inject(WasmSelectionApiService);

    setSelectedHandle(handle: number): void {
        const selected = handle !== NONE;

        try {
            this.wasmSelectionApiService.setOutlineParams(
                selected ? OUTLINE_MODE.selected : OUTLINE_MODE.disabled,
                SELECTION_COLOR.r,
                SELECTION_COLOR.g,
                SELECTION_COLOR.b,
                selected ? 1.0 : 0.0
            );
        } catch {
            // WASM may not be initialized yet.
        }
    }
}
