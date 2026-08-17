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

    async ready(): Promise<void> {
        if (this.initialized) {
            return;
        }
        if (!this.initPromise) {
            throw new Error('WasmLoaderService.ready() called before init()');
        }
        return this.initPromise;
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
        tangent: GPUBuffer,
        index: GPUBuffer,
        vertexCount: number,
        indexCount: number,
    ): void {
        if (!this.exports.set_mesh_buffers) {
            throw new Error('WASM: set_mesh_buffers not exported');
        }

        this.exports.set_mesh_buffers(handle, position, normal, uv, tangent, index, vertexCount, indexCount);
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

    setShadingMode(mode: string): void {
        if (!this.exports?.set_shading_mode) {
            throw new Error('WASM: set_shading_mode not exported');
        }
        this.exports.set_shading_mode(mode);
    }

    uploadMaterialShader(materialId: number, fragmentWgsl: string, manifestJson: string): void {
        if (!this.exports.upload_material_shader) {
            throw new Error('WASM: upload_material_shader not exported');
        }

        this.exports.upload_material_shader(materialId, fragmentWgsl, manifestJson);
    }

    updateMaterialUniformF32(materialId: number, name: string, value: number): void {
        if (!this.exports.update_material_f32) {
            throw new Error('WASM: update_material_uniform_f32 not exported');
        }
        this.exports.update_material_f32(materialId, name, value);
    }

    updateMaterialUniformVec3(materialId: number, name: string, value: [number, number, number]): void {
        if (!this.exports.update_material_vec3) {
            throw new Error('WASM: update_material_vec3 not exported');
        }

        this.exports.update_material_vec3(materialId, name, value[0], value[1], value[2]);
    }

    updateMaterialLightData(materialId: number, data: Uint8Array): void {
        if (!this.exports.update_material_light_data) {
            throw new Error('WASM: update_material_light_data not exported');
        }
        this.exports.update_material_light_data(materialId, data);
    }

    updateMaterialLightCount(materialId: number, count: number): void {
        if (!this.exports.update_material_light_count) {
            throw new Error('WASM: update_material_light_count not exported');
        }
        this.exports.update_material_light_count(materialId, count);
    }

    updateMaterialEnvMatrix(materialId: number, matrix: ArrayLike<number>): void {
        if (!this.exports.update_material_env_matrix) {
            throw new Error('WASM: update_material_env_matrix not exported');
        }
        this.exports.update_material_env_matrix(materialId, Float32Array.from(matrix));
    }

    updateMaterialEnvIntensity(materialId: number, intensity: number): void {
        if (!this.exports.update_material_env_intensity) {
            throw new Error('WASM: update_material_env_intensity not exported');
        }
        this.exports.update_material_env_intensity(materialId, intensity);
    }

    updateMaterialEnvMips(materialId: number, mips: number): void {
        if (!this.exports.update_material_env_mips) {
            throw new Error('WASM: update_material_env_mips not exported');
        }
        this.exports.update_material_env_mips(materialId, mips);
    }

    updateMaterialEnvSamples(materialId: number, samples: number): void {
        if (!this.exports.update_material_env_samples) {
            throw new Error('WASM: update_material_env_samples not exported');
        }
        this.exports.update_material_env_samples(materialId, samples);
    }

    updateMaterialRefractionTwoSided(materialId: number, enabled: boolean): void {
        if (!this.exports.update_material_refraction_two_sided) {
            throw new Error('WASM: update_material_refraction_two_sided not exported');
        }
        this.exports.update_material_refraction_two_sided(materialId, enabled ? 1 : 0);
    }

    updateMaterialViewPosition(materialId: number, position: [number, number, number]): void {
        if (!this.exports.update_material_view_position) {
            throw new Error('WASM: update_material_view_position not exported');
        }
        this.exports.update_material_view_position(materialId, position[0], position[1], position[2]);
    }

    updateMaterialTextureRgba16f(
        materialId: number,
        name: string,
        data: Uint8Array,
        width: number,
        height: number,
    ): void {
        if (!this.exports.update_material_texture_rgba16f) {
            throw new Error('WASM: update_material_texture_rgba16f not exported');
        }
        this.exports.update_material_texture_rgba16f(materialId, name, data, width, height);
    }

    async debugDumpMaterial(materialId: number): Promise<void> {
        if (!this.exports.debug_dump_material) {
            throw new Error('WASM: debug_dump_material not exported');
        }
        await this.exports.debug_dump_material(materialId);
    }

    setEditMode(active: boolean): void {
        if (!this.exports?.set_edit_mode) {
            throw new Error('WASM: set_edit_mode not exported');
        }
        this.exports.set_edit_mode(active);
    }

    async pickObject(viewportId: number, pixelX: number, pixelY: number): Promise<number> {
        if (!this.exports?.pick_object) {
            throw new Error('WASM: pick_object not exported');
        }
        return (await this.exports.pick_object(viewportId, pixelX, pixelY)) as number;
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

    debugSetEnabled(enabled: boolean): void {
        if (!this.exports?.debug_set_enabled) {
            throw new Error('WASM: debug_set_enabled not exported');
        }
        this.exports.debug_set_enabled(enabled);
    }

    debugGetLastFrame(): string {
        if (!this.exports?.debug_get_last_frame) {
            throw new Error('WASM: debug_get_last_frame not exported');
        }
        return this.exports.debug_get_last_frame() as string;
    }

    debugFlush(): void {
        if (!this.exports?.debug_flush) {
            throw new Error('WASM: debug_flush not exported');
        }
        this.exports.debug_flush();
    }

    debugClear(): void {
        if (!this.exports?.debug_clear) {
            throw new Error('WASM: debug_clear not exported');
        }
        this.exports.debug_clear();
    }

    debugDrawRect(x0: number, y0: number, x1: number, y1: number, r = 0.2, g = 0.8, b = 1.0, a = 1.0): void {
        if (!this.exports?.debug_draw_rect) {
            throw new Error('WASM: debug_draw_rect not exported');
        }
        this.exports.debug_draw_rect(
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
        );
    }

    debugDrawClear(): void {
        this.exports?.debug_draw_clear?.();
    }

    debugListTextures(): string[] {
        if (!this.exports?.debug_list_textures) {
            throw new Error('WASM: debug_list_textures not exported');
        }
        const raw = this.exports.debug_list_textures();
        return raw ? JSON.parse(raw) : [];
    }

    async debugCaptureTexture(name: string): Promise<Uint8Array> {
        if (!this.exports?.debug_capture_texture) {
            throw new Error('WASM: debug_capture_texture not exported');
        }

        // debug_capture_texture returns a js_sys::Promise — must be awaited
        const result: unknown = await this.exports.debug_capture_texture(name);

        if (result instanceof Uint8Array) {
            return result;
        }
        // wasm-bindgen sometimes wraps in ArrayBuffer or a WASM memory view
        if (result instanceof ArrayBuffer) {
            return new Uint8Array(result);
        }
        if (ArrayBuffer.isView(result)) {
            return new Uint8Array(
                (result as ArrayBufferView).buffer,
                (result as ArrayBufferView).byteOffset,
                (result as ArrayBufferView).byteLength,
            );
        }
        throw new Error(`debug_capture_texture: unexpected resolved type ${Object.prototype.toString.call(result)}`);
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
