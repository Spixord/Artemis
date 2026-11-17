import { inject, Injectable } from '@angular/core';
import { WasmLoaderService } from '@services/core/wasm/wasm-loader.service';
import { WasmInvokerService } from '@core/errors/services/wasm-invoker.service';
import { ArtemisEngineInstance, ArtemisRendererInstance } from '@services/core/wasm/wasm-module.types';
import { OVERLAY_MODE_U8, OverlayType } from '@core/domains/modeling/types/overlay-mode.types';

@Injectable({
    providedIn: 'root',
})
export class WasmSelectionApiService {
    private readonly wasmLoaderService = inject(WasmLoaderService);
    private readonly wasmInvokerService = inject(WasmInvokerService);

    private get engineApi(): ArtemisEngineInstance {
        return this.wasmLoaderService.getEngine();
    }

    private get rendererApi(): ArtemisRendererInstance {
        return this.wasmLoaderService.getRenderer();
    }

    async pickObject(viewportId: number, pixelX: number, pixelY: number): Promise<number> {
        const readback: Promise<unknown> = this.wasmInvokerService.call('selection.beginObjectPick', () =>
            this.rendererApi.begin_object_pick(viewportId, pixelX, pixelY),
        );
        await readback;
        return this.wasmInvokerService.call('selection.finishObjectPick', () =>
            this.rendererApi.finish_object_pick(viewportId),
        );
    }

    queueSelectionPick(pixelX: number, pixelY: number, additive: boolean): void {
        this.wasmInvokerService.call('selection.queueSelectionPick', () =>
            this.engineApi.queue_selection_pick(pixelX, pixelY, additive),
        );
    }

    queueBoxSelectPick(x0: number, y0: number, x1: number, y1: number, additive: boolean): void {
        this.wasmInvokerService.call('selection.queueBoxSelectPick', () =>
            this.engineApi.queue_box_select_pick(x0, y0, x1, y1, additive),
        );
    }

    getOverlaySelection(meshHandle: number): Uint32Array {
        return this.wasmInvokerService.call('selection.getOverlaySelection', () =>
            this.rendererApi.get_overlay_selection(meshHandle),
        );
    }

    setNodeSelectionData(nodeId: number, elementType: number, indices: Uint32Array): void {
        this.wasmInvokerService.call('selection.setNodeSelectionData', () =>
            this.engineApi.set_node_selection_data(nodeId, elementType, indices),
        );
    }

    getNodeSelectionIndices(nodeId: number): Uint32Array {
        return this.wasmInvokerService.call('selection.getNodeSelectionIndices', () =>
            this.engineApi.get_node_selection_indices(nodeId),
        );
    }

    getNodeSelectionElementType(nodeId: number): number {
        return this.wasmInvokerService.call('selection.getNodeSelectionElementType', () =>
            this.engineApi.get_node_selection_element_type(nodeId),
        );
    }

    getSelectionNodeIds(): Uint32Array {
        return this.wasmInvokerService.call('selection.getSelectionNodeIds', () =>
            this.engineApi.get_selection_node_ids(),
        );
    }

    setSelectedHandle(handle: number): void {
        this.wasmInvokerService.call('selection.setSelectedHandle', () => this.rendererApi.set_selected_handle(handle));
    }

    setOutlineParams(outlinePx: number, r: number, g: number, b: number, a: number): void {
        this.wasmInvokerService.call('selection.setOutlineParams', () =>
            this.rendererApi.set_outline_params(outlinePx, r, g, b, a),
        );
    }

    removeOverlay(objectHandle: number): void {
        this.wasmInvokerService.call('selection.removeOverlay', () => this.rendererApi.remove_overlay(objectHandle));
    }

    setOverlayMode(objectHandle: number, type: OverlayType): void {
        this.wasmInvokerService.call('selection.setOverlayMode', () =>
            this.rendererApi.set_overlay_mode(objectHandle, OVERLAY_MODE_U8[type]),
        );
    }

    getOverlayMode(objectHandle: number): OverlayType {
        const u8: number = this.wasmInvokerService.call('selection.getOverlayMode', () =>
            this.rendererApi.get_overlay_mode(objectHandle),
        );
        const map: Record<number, OverlayType> = {
            0: OverlayType.VERTEX,
            1: OverlayType.EDGE,
            2: OverlayType.FACE,
        };
        return map[u8] ?? OverlayType.FACE;
    }
}
