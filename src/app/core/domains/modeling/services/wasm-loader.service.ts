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
    const mod = this.getModule();

    if (!mod.get_registry_schema()) {
      throw new Error('WASM: get_registry_schema not exported');
    }

    return mod.get_registry_schema();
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

  /**
   * Switch shading mode on the renderer.
   * @param mode 'matcap'
   */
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

  setOverlayMode(meshHandle: number, type: OverlayType): void {
    if (!this.exports?.set_overlay_mode) {
      throw new Error('WASM: set_overlay_mode not exported');
    }
    this.exports.set_overlay_mode(meshHandle, OVERLAY_MODE_U8[type]);
  }

  getOverlayMode(meshHandle: number): OverlayType {
    if (!this.exports?.get_overlay_mode) {
      throw new Error('WASM: get_overlay_mode not exported');
    }
    const u8: number = this.exports.get_overlay_mode(meshHandle);
    const map: Record<number, OverlayType> = {
      0: OverlayType.VERTEX,
      1: OverlayType.EDGE,
      2: OverlayType.FACE,
    };
    return map[u8] ?? OverlayType.FACE;
  }

  removeOverlay(meshHandle: number): void {
    if (!this.exports?.remove_overlay) {
      return;
    }
    this.exports.remove_overlay(meshHandle);
  }

  /**
   * Enqueue the GPU picking compute pass. Returns immediately — GPU work is async.
   * @param meshHandle  Integer handle for the target mesh.
   * @param ndcX        Normalised device X in [-1, 1] (from Three.js pointer event).
   * @param ndcY        Normalised device Y in [-1, 1] (from Three.js pointer event).
   * @param proj        Column-major 4×4 projection matrix (Float32Array[16]).
   * @param view        Column-major 4×4 view matrix (Float32Array[16]).
   * @param threshold   World-space snap radius for vertex / edge modes.
   */
  dispatchPickOverlay(
    meshHandle: number,
    ndcX: number,
    ndcY: number,
    proj: Float32Array,
    view: Float32Array,
    threshold: number,
  ): void {
    if (!this.exports?.dispatch_pick_overlay) {
      throw new Error('WASM: dispatch_pick_overlay not exported');
    }
    if (proj.length !== 16 || view.length !== 16) {
      throw new Error('dispatchPickOverlay: proj and view must be Float32Array[16]');
    }
    this.exports.dispatch_pick_overlay(meshHandle, ndcX, ndcY, proj, view, threshold);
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

  async runOpJson(handle: number, opName: string, params: any): Promise<any> {
    if (!this.exports?.run_op_json) {
      throw new Error('WASM: run_op_json not exported');
    }

    // Extract selection and params from the params object
    const selection = params.selection || { scope: 'Face', handles: [] };
    const opParams = {
      distance: params.distance ?? 1.0,
      mode: params.mode ?? 'VertexNormal',
      create_caps: params.create_caps ?? true,
      merge_distance: params.merge_distance ?? 0.0,
    };

    // Convert selection to the format expected by Rust
    const selectionJson = JSON.stringify({
      scope: 'Face',
      handles: selection.faces || selection.handles || [],
    });

    const paramsJson = JSON.stringify(opParams);

    console.log('WASM call:', {
      handle,
      opName,
      selection: selectionJson,
      params: paramsJson,
    });

    let rawRes: any;
    try {
      rawRes = this.exports.run_op_json(handle, opName, selectionJson, paramsJson);
    } catch (err) {
      console.error('runOpJson wasm call failed', err);
      throw err;
    }

    // Parse the response
    if (typeof rawRes === 'string') {
      try {
        const parsed = JSON.parse(rawRes);
        if (parsed.error) {
          throw new Error(parsed.error);
        }
        return parsed;
      } catch (e) {
        if (e instanceof Error && e.message.startsWith('Unexpected')) {
          return rawRes;
        }
        throw e;
      }
    }

    return rawRes;
  }

  /**
   * Run operation in preview mode (non-destructive)
   */
  async runOpPreview(handle: number, opName: string, selection: any, params: any, seq: number): Promise<any> {
    if (!this.exports?.run_op_preview_json) {
      throw new Error('WASM: run_op_preview_json not exported');
    }

    const selectionJson = JSON.stringify(selection);
    const paramsJson = JSON.stringify(params);

    console.log('WASM preview call:', {
      handle,
      opName,
      selection: selectionJson,
      params: paramsJson,
      seq,
    });

    let rawRes: any;
    try {
      rawRes = this.exports.run_op_preview_json(handle, opName, selectionJson, paramsJson, seq);
    } catch (err) {
      console.error('runOpPreview wasm call failed', err);
      throw err;
    }

    // Parse the response
    if (typeof rawRes === 'string') {
      try {
        const parsed = JSON.parse(rawRes);
        if (parsed.error) {
          throw new Error(parsed.error);
        }

        // The snapshot data is INLINE in the JSON, not in WASM memory
        // Convert arrays to TypedArrays
        return this.convertPreviewResult(parsed);
      } catch (e) {
        if (e instanceof Error && e.message.startsWith('Unexpected')) {
          return rawRes;
        }
        throw e;
      }
    }

    return rawRes;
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

  /**
   * Convert preview result arrays to TypedArrays
   */
  private convertPreviewResult(parsed: any): any {
    const result: any = {
      seq: parsed.seq,
      topology_changed: parsed.topology_changed,
      compute_time_us: parsed.compute_time_us,
      vertex_count: parsed.vertex_count,
    };

    // Convert snapshot arrays to TypedArrays
    if (parsed.full_snapshot) {
      const snap = parsed.full_snapshot;
      result.full_snapshot = {
        positions: new Float32Array(snap.positions || []),
        normals: new Float32Array(snap.normals || []),
        uvs: new Float32Array(snap.uvs || []),
        indices: new Uint32Array(snap.indices || []),
        loops: new Uint32Array(snap.loops || []),
        face_counts: new Uint32Array(snap.face_counts || []),
      };
    }

    // For position-only deltas
    if (parsed.positions && !parsed.full_snapshot) {
      result.positions = new Float32Array(parsed.positions);
    }

    return result;
  }
}
