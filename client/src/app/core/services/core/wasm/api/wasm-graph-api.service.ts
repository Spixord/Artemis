import { inject, Injectable } from '@angular/core';
import { WasmLoaderService } from '@services/core/wasm/wasm-loader.service';
import { WasmInvokerService } from '@core/errors/services/wasm-invoker.service';
import { ArtemisEngineInstance } from '@services/core/wasm/wasm-module.types';
import { WasmFrameBridgeService } from '@services/core/wasm/wasm-frame-bridge.service';

@Injectable({ providedIn: 'root' })
export class WasmGraphApiService {
    private readonly wasmLoaderService = inject(WasmLoaderService);
    private readonly wasmInvokerService = inject(WasmInvokerService);
    private readonly wasmFrameBridgeService = inject(WasmFrameBridgeService);

    private get api(): ArtemisEngineInstance {
        return this.wasmLoaderService.getEngine();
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
        this.wasmFrameBridgeService.runTape(viewportId);
    }
}
