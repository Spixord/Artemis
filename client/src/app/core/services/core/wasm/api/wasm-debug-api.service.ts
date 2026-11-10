import { inject, Injectable } from '@angular/core';
import { WasmLoaderService } from '../wasm-loader.service';
import { WasmInvokerService } from '@core/errors/services/wasm-invoker.service';
import { ArtemisEngineInstance, ArtemisRendererInstance } from '../wasm-module.types';

@Injectable({
    providedIn: 'root',
})
export class WasmDebugApiService {
    private readonly wasmLoaderService = inject(WasmLoaderService);
    private readonly wasmInvokerService = inject(WasmInvokerService);

    private get engineApi(): ArtemisEngineInstance {
        return this.wasmLoaderService.getEngine();
    }

    private get rendererApi(): ArtemisRendererInstance {
        return this.wasmLoaderService.getRenderer();
    }

    debugSetEnabled(enabled: boolean): void {
        this.wasmInvokerService.call('debug.debugSetEnabled', () => this.engineApi.debug_set_enabled(enabled));
    }

    debugGetLastFrame(): string {
        return this.wasmInvokerService.call('debug.debugGetLastFrame', () => this.engineApi.debug_get_last_frame());
    }

    debugFlush(): void {
        this.wasmInvokerService.call('debug.debugFlush', () => this.engineApi.debug_flush());
    }

    debugClear(): void {
        this.wasmInvokerService.call('debug.debugClear', () => this.engineApi.debug_clear());
    }

    debugDrawRect(x0: number, y0: number, x1: number, y1: number, r = 0.2, g = 0.8, b = 1.0, a = 1.0): void {
        this.wasmInvokerService.call('debug.debugDrawRect', () =>
            this.rendererApi.debug_draw_rect(
                // eslint-disable-next-line no-bitwise
                x0 >>> 0,
                // eslint-disable-next-line no-bitwise
                y0 >>> 0,
                // eslint-disable-next-line no-bitwise
                x1 >>> 0,
                // eslint-disable-next-line no-bitwise
                y1 >>> 0,
                r,
                g,
                b,
                a,
            ),
        );
    }

    debugDrawClear(): void {
        this.wasmInvokerService.call('debug.debugDrawClear', () => this.rendererApi.debug_draw_clear());
    }

    debugListTextures(): string[] {
        const raw = this.wasmInvokerService.call('debug.debugListTextures', () =>
            this.rendererApi.debug_list_textures(),
        );
        return raw ? JSON.parse(raw) : [];
    }

    debugCaptureTexture(name: string): Promise<Uint8Array> {
        return this.wasmInvokerService.callAsync('debug.captureTexture', () =>
            this.rendererApi.debug_capture_texture(name),
        );
    }
}
