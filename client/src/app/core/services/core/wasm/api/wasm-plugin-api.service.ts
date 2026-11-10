import { inject, Injectable } from '@angular/core';
import { WasmInvokerService } from '@core/errors/services/wasm-invoker.service';
import { WasmLoaderService } from '@services/core/wasm/wasm-loader.service';
import { ArtemisEngineInstance } from '@services/core/wasm/wasm-module.types';

@Injectable({ providedIn: 'root' })
export class WasmPluginApiService {
    private readonly wasmLoaderService = inject(WasmLoaderService);
    private readonly wasmInvokerService = inject(WasmInvokerService);

    private get api(): ArtemisEngineInstance {
        return this.wasmLoaderService.getEngine();
    }

    command<TResponse>(pluginId: string, command: string, payload: object): TResponse {
        return this.wasmInvokerService.call(
            `plugin.${command}`,
            () => JSON.parse(this.api.plugin_command(pluginId, command, JSON.stringify(payload))) as TResponse,
        );
    }

    commandBinary<TResponse = { ok: boolean }>(pluginId: string, command: string, payload: Uint8Array): TResponse {
        return this.wasmInvokerService.call(
            `plugin.${command}`,
            () =>
                JSON.parse(
                    new TextDecoder().decode(this.api.plugin_command_bytes(pluginId, command, payload)),
                ) as TResponse,
        );
    }
}
