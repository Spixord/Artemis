import { inject, Injectable } from '@angular/core';
import { SceneCoreService } from '@services/scene/scene-core.service';
import { ModeManagerService } from '@core/mode/services/mode-manager.service';
import { WasmLoaderService } from '@core/domains/modeling/services/wasm-loader.service';

@Injectable({ providedIn: 'root' })
export class OutlineEffectService {
  private readonly sceneCoreService = inject(SceneCoreService);
  private readonly modeManagerService = inject(ModeManagerService);
  private readonly wasmLoaderService = inject(WasmLoaderService);

  setSelectedHandle(handle: number): void {
    try {
      this.wasmLoaderService.setSelectedHandle(handle);

      this.wasmLoaderService.setOutlineParams(handle !== 0 ? 2 : 0, 0.4, 0.631, 1.0, handle !== 0 ? 1.0 : 0.0);
    } catch {
      /* wasm not ready */
    }
  }

  async render(): Promise<void> {
    await this.sceneCoreService.render();
  }
}
