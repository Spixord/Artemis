import { inject, Injectable } from '@angular/core';
import { WasmLoaderService } from '@services/core/wasm/wasm-loader.service';
import { WasmInvokerService } from '@core/errors/services/wasm-invoker.service';
import { ArtemisRendererInstance } from '@services/core/wasm/wasm-module.types';

@Injectable({
    providedIn: 'root',
})
export class WasmViewportApiService {
    private readonly wasmLoaderService = inject(WasmLoaderService);
    private readonly wasmInvokerService = inject(WasmInvokerService);

    private get api(): ArtemisRendererInstance {
        return this.wasmLoaderService.getRenderer();
    }

    setCanvasContext(
        viewportId: number,
        ctx: GPUCanvasContext,
        format: GPUTextureFormat,
        width: number,
        height: number,
    ): void {
        this.wasmInvokerService.call('viewport.setCanvasContext', () =>
            this.api.set_canvas_context(viewportId, ctx, format, width, height),
        );
    }

    onCanvasResize(viewportId: number, width: number, height: number): void {
        this.wasmInvokerService.call('viewport.canvasResize', () =>
            this.api.on_canvas_resize(viewportId, width, height),
        );
    }

    setGridVisible(viewportId: number, visible: boolean): void {
        this.wasmInvokerService.call('viewport.setGridVisible', () => this.api.set_grid_visible(viewportId, visible));
    }

    getGridVisible(viewportId: number): boolean {
        return this.wasmInvokerService.call('viewport.getGridVisible', () => this.api.get_grid_visible(viewportId));
    }

    setGridScale(viewportId: number, scale: number): void {
        this.wasmInvokerService.call('viewport.setGridScale', () => this.api.set_grid_scale(viewportId, scale));
    }
}
