import { Injectable } from '@angular/core';
import { OverlayType } from '@core/domains/modeling/types/overlay.types';
import { OVERLAY_MODE_U8 } from '@core/domains/modeling/types/overlay-mode.types';

@Injectable({
    providedIn: 'root',
})
export class WasmLoaderService {
    private static instance: WasmLoaderService;
    private exports: any = null;
    private initialized = false;
    private initPromise: Promise<void> | null = null;

    constructor() {
        if (WasmLoaderService.instance) {
            return WasmLoaderService.instance;
        }
        WasmLoaderService.instance = this;
    }

    async init(device?: GPUDevice, queue?: GPUQueue): Promise<void> {
        if (this.initialized) {
            return;
        }
        if (this.initPromise) {
            return this.initPromise;
        }

        this.initPromise = this.doInit(device, queue);
        return this.initPromise;
    }

    isInitialized(): boolean {
        return this.initialized;
    }

    getModule(): any {
        if (!this.initialized) {
            throw new Error('WASM not initialized');
        }
        return this.exports;
    }

    getRegistrySchema(): string {
        if (!this.exports?.get_registry_schema) {
            throw new Error('WASM: get_registry_schema not exported');
        }

        return this.exports.get_registry_schema();
    }

    /**
     * Get a specific node definition by label
     */
    async getNodeByLabel(label: string): Promise<string> {
        if (!this.exports?.get_node_by_label) {
            throw new Error('WASM: get_node_by_label not exported');
        }
        return this.exports.get_node_by_label(label);
    }

    /**
     * Get shader source for a given opcode
     */
    async getShaderSource(opcode: number): Promise<string> {
        if (!this.exports?.get_shader_source) {
            throw new Error('WASM: get_shader_source not exported');
        }
        return this.exports.get_shader_source(opcode);
    }

    /**
     * List all domain names
     */
    async listDomainNames(): Promise<string[]> {
        if (!this.exports?.list_domain_names) {
            throw new Error('WASM: list_domain_names not exported');
        }
        const json = this.exports.list_domain_names();
        return JSON.parse(json);
    }

    /**
     * List category names for a domain
     */
    async listCategoryNames(domainName: string): Promise<string[]> {
        if (!this.exports?.list_category_names) {
            throw new Error('WASM: list_category_names not exported');
        }
        const json = this.exports.list_category_names(domainName);
        return JSON.parse(json);
    }

    /**
     * List node names for a category
     */
    async listNodeNames(categoryName: string): Promise<string[]> {
        if (!this.exports?.list_node_names) {
            throw new Error('WASM: list_node_names not exported');
        }
        const json = this.exports.list_node_names(categoryName);
        return JSON.parse(json);
    }

    setCanvasContext(ctx: GPUCanvasContext, format: GPUTextureFormat, width: number, height: number): void {
        if (!this.exports.set_canvas_context) {
            throw new Error('WASM: set_canvas not exported');
        }

        this.exports.set_canvas_context(ctx, format, width, height);
    }

    onCanvasResize(width: number, height: number): void {
        if (!this.exports.on_canvas_resize) {
            throw new Error('WASM: on_canvas_resize not exported');
        }

        this.exports.on_canvas_resize(width, height);
    }

    setMeshBuffers(
        handle: number,
        position: GPUBuffer,
        normal: GPUBuffer,
        uv: GPUBuffer,
        index: GPUBuffer,
        vertexCount: number,
        indexCount: number,
    ): void {
        if (!this.exports.set_mesh_buffers) {
            throw new Error('WASM: set_mesh_buffers not exported');
        }

        this.exports.set_mesh_buffers(handle, position, normal, uv, index, vertexCount, indexCount);
    }

    async uploadMatcap(url: string): Promise<void> {
        if (!this.exports?.upload_matcap) {
            throw new Error('WASM: upload_matcap not exported');
        }

        try {
            const response = await fetch(url);
            const blob = await response.blob();
            const bitmap = await createImageBitmap(blob);

            const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
            const ctx = canvas.getContext('2d')!;
            ctx.drawImage(bitmap, 0, 0);
            const { width, height } = bitmap;
            const imageData = ctx.getImageData(0, 0, width, height);
            bitmap.close();

            this.exports.upload_matcap(new Uint8Array(imageData.data.buffer), width, height);
        } catch (err) {
            console.error('uploadMatcap failed, uploading 4x4 white fallback:', err);
        }
    }

    setShadingMode(mode: 'matcap'): void {
        if (!this.exports?.set_shading_mode) {
            throw new Error('WASM: set_shading_mode not exported');
        }
        this.exports.set_shading_mode(mode);
    }

    setEditMode(active: boolean): void {
        if (!this.exports?.set_edit_mode) {
            throw new Error('WASM: set_edit_mode not exported');
        }
        this.exports.set_edit_mode(active);
    }

    pickObject(ndcX: number, ndcY: number, proj: Float32Array, view: Float32Array): number {
        if (!this.exports?.pick_object) {
            throw new Error('WASM: pick_object not exported');
        }
        return this.exports.pick_object(ndcX, ndcY, proj, view) as number;
    }

    setSelectedHandle(handle: number): void {
        if (!this.exports?.set_selected_handle) {
            throw new Error('WASM: set_selected_handle not exported');
        }
        this.exports.set_selected_handle(handle);
    }

    setOutlineParams(outlinePx: number, r: number, g: number, b: number, a: number): void {
        if (!this.exports?.set_outline_params) {
            throw new Error('WASM: set_outline_params not exported');
        }

        this.exports.set_outline_params(outlinePx, r, g, b, a);
    }

    compileGraph(graphJson: string): void {
        if (!this.exports?.compile_graph) {
            throw new Error('WASM: compile_graph not exported');
        }

        this.exports.compile_graph(graphJson);
    }

    patchNodeValue(nodeId: number, port: number, valueJson: string): boolean {
        if (!this.exports?.patch_node_value) {
            throw new Error('WASM: patch_node_value not exported');
        }

        return this.exports.patch_node_value(nodeId, port, valueJson);
    }

    setDisplayNode(nodeId: number): void {
        if (!this.exports?.set_display_node) {
            throw new Error('WASM: set_display_node not exported');
        }
        this.exports.set_display_node(nodeId);
    }

    getDisplayNode(): number | null {
        if (!this.exports?.get_display_node) {
            throw new Error('WASM: get_display_node not exported');
        }

        try {
            return this.exports.get_display_node();
        } catch (e) {
            return null;
        }
    }

    runTape(): void {
        if (!this.exports?.run_tape) {
            throw new Error('WASM: run_tape not exported');
        }

        this.exports.run_tape();
    }

    renderFrame(proj: Float32Array, view: Float32Array): void {
        if (!this.exports?.render_frame) {
            throw new Error('WASM: render_frame not exported');
        }

        this.exports.render_frame(proj, view);
    }

    getNodeForObject(objectHandle: number): number {
        if (!this.exports?.get_node_for_object) {
            throw new Error('WASM: get_node_for_object not exported');
        }
        return this.exports.get_node_for_object(objectHandle) as number;
    }

    getObjectForNode(nodeId: number): number {
        if (!this.exports?.get_object_for_node) {
            throw new Error('WASM: get_object_for_node not exported');
        }
        return this.exports.get_object_for_node(nodeId) as number;
    }

    setOverlayMode(objectHandle: number, type: OverlayType): void {
        if (!this.exports?.set_overlay_mode) {
            throw new Error('WASM: set_overlay_mode not exported');
        }
        this.exports.set_overlay_mode(objectHandle, OVERLAY_MODE_U8[type]);
    }

    getOverlayMode(objectHandle: number): OverlayType {
        if (!this.exports?.get_overlay_mode) {
            throw new Error('WASM: get_overlay_mode not exported');
        }
        const u8: number = this.exports.get_overlay_mode(objectHandle);
        const map: Record<number, OverlayType> = {
            0: OverlayType.VERTEX,
            1: OverlayType.EDGE,
            2: OverlayType.FACE,
        };
        return map[u8] ?? OverlayType.FACE;
    }

    removeOverlay(objectHandle: number): void {
        if (!this.exports?.remove_overlay) {
            return;
        }
        this.exports.remove_overlay(objectHandle);
    }

    dispatchPickOverlay(meshHandle: number, pixelX: number, pixelY: number): void {
        if (!this.exports?.dispatch_pick_overlay) {
            throw new Error('WASM: dispatch_pick_overlay not exported');
        }
        this.exports.dispatch_pick_overlay(meshHandle, pixelX, pixelY);
    }

    /**
     * Returns a Promise that resolves when the GPU readback buffer has been mapped.
     * Await this after dispatchPickOverlay before calling finishPickOverlay.
     */
    mapPickReadback(meshHandle: number): Promise<void> {
        if (!this.exports?.map_pick_readback) {
            throw new Error('WASM: map_pick_readback not exported');
        }
        // The WASM export returns a JS Promise directly (wasm-bindgen maps it).
        return this.exports.map_pick_readback(meshHandle) as Promise<void>;
    }

    finishPickOverlay(meshHandle: number, additive: boolean): number | undefined {
        if (!this.exports?.finish_pick_overlay) {
            throw new Error('WASM: finish_pick_overlay not exported');
        }
        const result: number = this.exports.finish_pick_overlay(meshHandle, additive);
        return result === 0xffffffff ? undefined : result;
    }

    getOverlaySelection(meshHandle: number): Uint32Array {
        if (!this.exports?.get_overlay_selection) {
            throw new Error('WASM: get_overlay_selection not exported');
        }
        return this.exports.get_overlay_selection(meshHandle) as Uint32Array;
    }

    setSourceMesh(meshHandle: number): void {
        if (!this.exports?.set_source_mesh) {
            throw new Error('WASM: set_source_mesh not exported');
        }
        this.exports.set_source_mesh(meshHandle);
    }

    getActiveOutputHandle(): number {
        if (!this.exports?.get_active_output_handle) {
            throw new Error('WASM: get_active_output_handle not exported');
        }
        return this.exports.get_active_output_handle() as number;
    }

    setSelectionIndices(nodeId: number, indices: Uint32Array): void {
        if (!this.exports?.set_selection_indices) {
            throw new Error('WASM: set_selection_indices not exported');
        }
        this.exports.set_selection_indices(nodeId, indices);
    }

    clearSelectionIndices(nodeId: number): void {
        if (!this.exports?.clear_selection_indices) {
            throw new Error('WASM: clear_selection_indices not exported');
        }
        this.exports.clear_selection_indices(nodeId);
    }

    getSelectionIndices(nodeId: number): Uint32Array {
        if (!this.exports?.get_selection_indices) {
            throw new Error('WASM: get_selection_indices not exported');
        }
        return this.exports.get_selection_indices(nodeId) as Uint32Array;
    }

    setGridVisible(visible: boolean): void {
        if (!this.exports?.get_grid_visible) {
            throw new Error('WASM: set_grid_visible not exported');
        }
        return this.exports.set_grid_visible(visible);
    }

    getGridVisible(): boolean {
        if (!this.exports?.get_grid_visible) {
            throw new Error('WASM: get_grid_visible not exported');
        }
        return this.exports.get_grid_visible();
    }

    private async doInit(device?: GPUDevice, queue?: GPUQueue): Promise<void> {
        try {
            const wasmPath = '/editor/assets/wasm/rust_core.js';
            const mod = await import(/* @vite-ignore */ wasmPath);

            if (typeof mod.default === 'function') {
                await mod.default();
            }

            this.exports = mod;

            if (typeof mod.init_engine === 'function') {
                mod.init_engine(device, queue);
            }

            this.initialized = true;
            console.log('WASM initialized');
        } catch (err) {
            this.initPromise = null;
            console.error('WASM init failed', err);
            throw err;
        }
    }
}
