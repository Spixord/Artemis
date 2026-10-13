import { inject, Injectable } from '@angular/core';
import { WasmLoaderService } from '@services/core/wasm/wasm-loader.service';
import { WasmInvokerService } from '@core/errors/services/wasm-invoker.service';
import { ArtemisWasmModule } from '@services/core/wasm/wasm-module.types';

@Injectable({ providedIn: 'root' })
export class WasmGraphApiService {
    private readonly wasmLoaderService = inject(WasmLoaderService);
    private readonly wasmInvokerService = inject(WasmInvokerService);

    private get api(): ArtemisWasmModule {
        return this.wasmLoaderService.getModule();
    }

    compileGraph(graphJson: string): void {
        this.wasmInvokerService.call('graph.compileGraph', () => this.api.compile_graph(graphJson));
    }

    patchNodeValue(nodeId: number, port: number, valueJson: string): boolean {
        return this.wasmInvokerService.call('graph.patchNodeValue', () =>
            this.api.patch_node_value(nodeId, port, valueJson),
        );
    }

    runTape(viewportId: number): void {
        this.wasmInvokerService.call('graph.runTape', () => {
            this.api.run_tape(viewportId);

            return Number(this.api.get_scene_outliner_revision());
        });
    }
}
