import { inject, Injectable } from '@angular/core';
import { SceneCoreService } from '@services/scene/scene-core.service';
import { WasmLoaderService } from '@services/core/wasm-loader.service';
import { NONE } from '@core/domains/node-graph/types/node-graph.types';

@Injectable({ providedIn: 'root' })
export class OutlineEffectService {
  private readonly sceneCoreService = inject(SceneCoreService);
  private readonly wasmLoaderService = inject(WasmLoaderService);

  setSelectedHandle(handle: number): void {
    try {
      this.wasmLoaderService.setSelectedHandle(handle);

      this.wasmLoaderService.setOutlineParams(handle !== NONE ? 2 : 0, 0.4, 0.631, 1.0, handle !== 0 ? 1.0 : 0.0);
    } catch {
      /* wasm not ready */
    }
  }

  async render(): Promise<void> {
    await this.sceneCoreService.render();
  }
}
