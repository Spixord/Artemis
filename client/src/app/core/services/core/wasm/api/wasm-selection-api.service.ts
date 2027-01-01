import { inject, Injectable } from '@angular/core';
import { WasmLoaderService } from '@services/core/wasm/wasm-loader.service';
import { WasmInvokerService } from '@core/errors/services/wasm-invoker.service';
import { ArtemisRendererInstance } from '@services/core/wasm/wasm-module.types';
import { EngineClientService } from '@services/core/wasm/engine-client.service';
import { OVERLAY_MODE_U8, OverlayType } from '@core/domains/modeling/types/overlay-mode.types';

@Injectable({
    providedIn: 'root',
})
export class WasmSelectionApiService {
    private readonly wasmLoaderService = inject(WasmLoaderService);
    private readonly wasmInvokerService = inject(WasmInvokerService);
    private readonly engine = inject(EngineClientService);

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

    queueSelectionPick(pixelX: number, pixelY: number, additive: boolean): Promise<void> {
        return this.wasmInvokerService.callAsync('selection.queueSelectionPick', () =>
            this.engine.call('queue_selection_pick', [pixelX, pixelY, additive]),
        );
    }

    queueBoxSelectPick(x0: number, y0: number, x1: number, y1: number, additive: boolean): Promise<void> {
        return this.wasmInvokerService.callAsync('selection.queueBoxSelectPick', () =>
            this.engine.call('queue_box_select_pick', [x0, y0, x1, y1, additive]),
        );
    }

    getOverlaySelection(meshHandle: number): Uint32Array {
        return this.wasmInvokerService.call('selection.getOverlaySelection', () =>
            this.rendererApi.get_overlay_selection(meshHandle),
        );
    }

    /** Indices are copied to the worker, so the caller keeps its array. */
    setNodeSelectionData(nodeId: number, elementType: number, indices: Uint32Array): Promise<void> {
        return this.wasmInvokerService.callAsync('selection.setNodeSelectionData', () =>
            this.engine.call('set_node_selection_data', [nodeId, elementType, indices]),
        );
    }

    getNodeSelectionIndices(nodeId: number): Promise<Uint32Array> {
        return this.wasmInvokerService.callAsync('selection.getNodeSelectionIndices', () =>
            this.engine.call('get_node_selection_indices', [nodeId]),
        );
    }

    getNodeSelectionElementType(nodeId: number): Promise<number> {
        return this.wasmInvokerService.callAsync('selection.getNodeSelectionElementType', () =>
            this.engine.call('get_node_selection_element_type', [nodeId]),
        );
    }

    getSelectionNodeIds(): Promise<Uint32Array> {
        return this.wasmInvokerService.callAsync('selection.getSelectionNodeIds', () =>
            this.engine.call('get_selection_node_ids', []),
        );
    }

    getNodeObjectBounds(nodeId: number): Promise<Float32Array | undefined> {
        return this.wasmInvokerService.callAsync('selection.getNodeObjectBounds', () =>
            this.engine.call('get_node_object_bounds', [nodeId]),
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
