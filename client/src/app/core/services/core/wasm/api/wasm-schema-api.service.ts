import { inject, Injectable } from '@angular/core';
import { WasmLoaderService } from '@services/core/wasm/wasm-loader.service';
import { WasmInvokerService } from '@core/errors/services/wasm-invoker.service';
import { ArtemisEngineInstance } from '@services/core/wasm/wasm-module.types';

@Injectable({
    providedIn: 'root',
})
export class WasmSchemaApiService {
    private readonly wasmLoaderService = inject(WasmLoaderService);
    private readonly wasmInvokerService = inject(WasmInvokerService);

    private get api(): ArtemisEngineInstance {
        return this.wasmLoaderService.getEngine();
    }

    getRegistrySchema(): string {
        return this.wasmInvokerService.call('scene.getRegistrySchema', () => this.api.get_registry_schema());
    }
}
