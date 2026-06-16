import { Injectable } from '@angular/core';
import { OVERLAY_MODE_U8, OverlayType } from '@core/domains/modeling/types/overlay-mode.types';
import { NONE } from '@core/domains/node-graph/types/node-graph.types';

type OcctBridgeModule = {
    cwrap: (name: string, returnType: string | null, argTypes: string[]) => (...args: any[]) => any;
    FS: {
        writeFile: (path: string, data: Uint8Array) => void;
        unlink?: (path: string) => void;
    };
    UTF8ToString: (ptr: number, len?: number) => string;
    [key: string]: any;
};

@Injectable({
    providedIn: 'root',
})
export class WasmLoaderService {
    private static instance: WasmLoaderService;
    private exports: any = null;
    private initialized = false;
    private initPromise: Promise<void> | null = null;
    private occtBridge: OcctBridgeModule | null = null;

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

    async ensureOcctBridge(): Promise<void> {
        if (this.occtBridge) {
            return;
        }

        const occtPath = '/editor/assets/wasm/occt_bridge.js';
        const mod = await import(/* @vite-ignore */ occtPath);

        const factory = typeof mod.default === 'function' ? mod.default : null;
        const instance = factory ? await factory() : mod;

        if (typeof (instance as any).cwrap !== 'function') {
            throw new Error(
                'OCCT bridge did not expose cwrap. Rebuild occt_bridge with -sEXPORTED_RUNTIME_METHODS=["ccall","cwrap","FS","UTF8ToString"]',
            );
        }

        this.occtBridge = instance as OcctBridgeModule;

        const getJsonPtr = this.occtBridge.cwrap('occt_import_step_preview', 'number', ['string', 'number']);

        const freeString = this.occtBridge.cwrap('occt_free_string', null, ['number']);

        (globalThis as any).occt_import_step_preview = (vfsPath: string, quality: number): string => {
            const ptr = getJsonPtr(vfsPath, quality);
            if (!ptr) {
                return JSON.stringify({
                    ok: false,
                    positions: [],
                    indices: [],
                    meta: null,
                    error: 'native bridge returned null',
                });
            }

            const json = this.occtBridge!.UTF8ToString(ptr);
            freeString(ptr);
            return json;
        };
    }

    async writeOcctTempFile(fileName: string, bytes: Uint8Array): Promise<string> {
        await this.ensureOcctBridge();

        const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
        const vfsPath = `/tmp/${Date.now()}_${safeName}`;

        this.occtBridge!.FS.writeFile(vfsPath, bytes);
        return vfsPath;
    }

    removeOcctTempFile(vfsPath: string): void {
        try {
            this.occtBridge?.FS.unlink?.(vfsPath);
        } catch {
            // ignore
        }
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

    setCanvasContext(
        viewportId: number,
        ctx: GPUCanvasContext,
        format: GPUTextureFormat,
        width: number,
        height: number,
    ): void {
        if (!this.exports.set_canvas_context) {
            throw new Error('WASM: set_canvas not exported');
        }

        this.exports.set_canvas_context(viewportId, ctx, format, width, height);
    }

    onCanvasResize(viewportId: number, width: number, height: number): void {
        if (!this.exports.on_canvas_resize) {
            throw new Error('WASM: on_canvas_resize not exported');
        }

        this.exports.on_canvas_resize(viewportId, width, height);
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

    runTape(viewportId: number): void {
        if (!this.exports?.run_tape) {
            throw new Error('WASM: run_tape not exported');
        }

        this.exports.run_tape(viewportId);
    }

    renderFrame(viewportId: number, proj: Float32Array, view: Float32Array): void {
        if (!this.exports?.render_frame) {
            throw new Error('WASM: render_frame not exported');
        }

        this.exports.render_frame(viewportId, proj, view);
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

    setDisplayNode(nodeId: number): void {
        if (!this.exports?.set_display_node) {
            throw new Error('WASM: set_display_node not exported');
        }
        // eslint-disable-next-line no-bitwise
        this.exports.set_display_node(nodeId >>> 0);
    }

    getDisplayNode(): number {
        if (!this.exports?.get_display_node) {
            throw new Error('WASM: get_display_node not exported');
        }
        return this.exports.get_display_node() as number;
    }

    clearDisplayNode(): void {
        this.setDisplayNode(NONE);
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

    getOverlaySelection(meshHandle: number): Uint32Array {
        if (!this.exports?.get_overlay_selection) {
            throw new Error('WASM: get_overlay_selection not exported');
        }
        return this.exports.get_overlay_selection(meshHandle) as Uint32Array;
    }

    queueSelectionPick(pixelX: number, pixelY: number, additive: boolean): void {
        if (!this.exports?.queue_selection_pick) {
            throw new Error('WASM: queue_selection_pick not exported');
        }
        this.exports.queue_selection_pick(pixelX, pixelY, additive);
    }

    queueBoxSelectPick(x0: number, y0: number, x1: number, y1: number, additive: boolean): void {
        if (!this.exports?.queue_box_select_pick) {
            throw new Error('WASM: queue_box_select_pick not exported');
        }
        this.exports.queue_box_select_pick(x0, y0, x1, y1, additive);
    }

    setGridVisible(viewportId: number, visible: boolean): void {
        if (!this.exports?.get_grid_visible) {
            throw new Error('WASM: set_grid_visible not exported');
        }
        return this.exports.set_grid_visible(viewportId, visible);
    }

    getGridVisible(viewportId: number): boolean {
        if (!this.exports?.get_grid_visible) {
            throw new Error('WASM: get_grid_visible not exported');
        }
        return this.exports.get_grid_visible(viewportId);
    }

    private async doInit(device?: GPUDevice, queue?: GPUQueue): Promise<void> {
        try {
            const wasmPath = '/editor/assets/wasm/artemis_runtime.js';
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
