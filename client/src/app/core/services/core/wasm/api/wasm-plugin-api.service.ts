import { inject, Injectable } from '@angular/core';
import { WasmInvokerService } from '@core/errors/services/wasm-invoker.service';
import { WasmLoaderService } from '@services/core/wasm/wasm-loader.service';
import { ArtemisWasmModule } from '@services/core/wasm/wasm-module.types';

@Injectable({ providedIn: 'root' })
export class WasmPluginApiService {
    private readonly wasmLoaderService = inject(WasmLoaderService);
    private readonly wasmInvokerService = inject(WasmInvokerService);

    private get api(): ArtemisWasmModule {
        return this.wasmLoaderService.getModule();
    }

    command<TResponse>(pluginId: string, command: string, payload: object): TResponse {
        return this.wasmInvokerService.call(
            `plugin.${command}`,
            () => JSON.parse(this.api.plugin_command(pluginId, command, JSON.stringify(payload))) as TResponse
        );
    }
}
