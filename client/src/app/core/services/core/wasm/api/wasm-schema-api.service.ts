import { inject, Injectable } from '@angular/core';
import { WasmInvokerService } from '@core/errors/services/wasm-invoker.service';
import { EngineClientService } from '@services/core/wasm/engine-client.service';

@Injectable({
    providedIn: 'root',
})
export class WasmSchemaApiService {
    private readonly wasmInvokerService = inject(WasmInvokerService);
    private readonly engine = inject(EngineClientService);

    getRegistrySchema(): Promise<string> {
        return this.wasmInvokerService.callAsync('scene.getRegistrySchema', () =>
            this.engine.call('get_registry_schema', []),
        );
    }
}
