import { inject, Injectable } from '@angular/core';
import { WasmInvokerService } from '@core/errors/services/wasm-invoker.service';
import { WasmFrameBridgeService } from '@services/core/wasm/wasm-frame-bridge.service';
import { EngineClientService } from '@services/core/wasm/engine-client.service';

@Injectable({ providedIn: 'root' })
export class WasmGraphApiService {
    private readonly wasmInvokerService = inject(WasmInvokerService);
    private readonly wasmFrameBridgeService = inject(WasmFrameBridgeService);
    private readonly engine = inject(EngineClientService);

    compileGraph(graphJson: string): Promise<void> {
        return this.wasmInvokerService.callAsync('graph.compileGraph', () =>
            this.engine.call('compile_graph', [graphJson]),
        );
    }

    patchNodeValue(nodeId: number, port: number, valueJson: string): Promise<boolean> {
        return this.wasmInvokerService.callAsync('graph.patchNodeValue', () =>
            this.engine.call('patch_node_value', [nodeId, port, valueJson]),
        );
    }

    runTape(viewportId: number): Promise<void> {
        return this.wasmFrameBridgeService.runTape(viewportId);
    }
}
