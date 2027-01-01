import { inject, Injectable } from '@angular/core';
import { WasmInvokerService } from '@core/errors/services/wasm-invoker.service';
import { EngineClientService } from '@services/core/wasm/engine-client.service';

@Injectable({ providedIn: 'root' })
export class WasmPluginApiService {
    private readonly wasmInvokerService = inject(WasmInvokerService);
    private readonly engine = inject(EngineClientService);

    command<TResponse>(pluginId: string, command: string, payload: object): Promise<TResponse> {
        return this.wasmInvokerService.callAsync(`plugin.${command}`, async () => {
            const json = await this.engine.call('plugin_command', [pluginId, command, JSON.stringify(payload)]);
            return JSON.parse(json) as TResponse;
        });
    }

    /** The payload buffer is moved to the worker when the view covers all of it; otherwise it is copied. */
    commandBinary<TResponse = { ok: boolean }>(
        pluginId: string,
        command: string,
        payload: Uint8Array,
    ): Promise<TResponse> {
        const ownsBuffer = payload.byteOffset === 0 && payload.byteLength === payload.buffer.byteLength;

        return this.wasmInvokerService.callAsync(`plugin.${command}`, async () => {
            const bytes = await this.engine.call(
                'plugin_command_bytes',
                [pluginId, command, payload],
                ownsBuffer ? [payload.buffer as ArrayBuffer] : [],
            );
            return JSON.parse(new TextDecoder().decode(bytes)) as TResponse;
        });
    }
}
