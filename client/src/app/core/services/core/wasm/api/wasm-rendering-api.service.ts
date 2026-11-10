import { inject, Injectable } from '@angular/core';
import { WasmLoaderService } from '@services/core/wasm/wasm-loader.service';
import { WasmInvokerService } from '@core/errors/services/wasm-invoker.service';
import { ArtemisRendererInstance } from '@services/core/wasm/wasm-module.types';

@Injectable({
    providedIn: 'root',
})
export class WasmRenderingApiService {
    private readonly wasmLoaderService = inject(WasmLoaderService);
    private readonly wasmInvokerService = inject(WasmInvokerService);

    private get api(): ArtemisRendererInstance {
        return this.wasmLoaderService.getRenderer();
    }

    async uploadMatcap(url: string): Promise<void> {
        const response = await fetch(url);
        const blob = await response.blob();
        const bitmap = await createImageBitmap(blob);

        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        const ctx = canvas.getContext('2d')!;
        ctx.drawImage(bitmap, 0, 0);
        const { width, height } = bitmap;
        const imageData = ctx.getImageData(0, 0, width, height);
        bitmap.close();

        this.wasmInvokerService.call('rendering.uploadMatcap', () =>
            this.api.upload_matcap(new Uint8Array(imageData.data.buffer), width, height),
        );
    }

    setShadingMode(mode: string): void {
        this.wasmInvokerService.call('rendering.setShadingMode', () => this.api.set_shading_mode(mode));
    }

    setEditMode(active: boolean): void {
        this.wasmInvokerService.call('rendering.setEditMode', () => this.api.set_edit_mode(active));
    }

    renderFrame(viewportId: number, proj: Float32Array, view: Float32Array): void {
        this.wasmInvokerService.call('rendering.renderFrame', () => this.api.render_frame(viewportId, proj, view));
    }
}
