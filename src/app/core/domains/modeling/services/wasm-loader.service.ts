import { Injectable } from '@angular/core';

export type WasmMeshData = {
  positions: Float32Array;
  indices: Uint32Array;
  normals?: Float32Array;
  uvs?: Float32Array;
};

@Injectable({
  providedIn: 'root',
})
export class WasmLoaderService {
  private static instance: WasmLoaderService;
  private wasmModule: any = null;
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
   * Switch shading mode on the WGPU renderer.
   * @param mode 'matcap'
   */
  setShadingMode(mode: 'matcap'): void {
    if (!this.exports?.set_shading_mode) {
      throw new Error('WASM: set_shading_mode not exported');
    }
    this.exports.set_shading_mode(mode);
  }

  // Pointer getters
  positionsPtr(handle: number): number | null {
    const v = this.exports?.positions_ptr?.(handle);
    return v === 0 ? null : v;
  }

  positionsLen(handle: number): number {
    return this.exports?.positions_len?.(handle) || 0;
  }

  indicesPtr(handle: number): number | null {
    const v = this.exports?.indices_ptr?.(handle);
    return v === 0 ? null : v;
  }

  indicesLen(handle: number): number {
    return this.exports?.indices_len?.(handle) || 0;
  }

  normalsPtr(handle: number): number | null {
    const v = this.exports?.normals_ptr?.(handle);
    return v === 0 ? null : v;
  }

  normalsLen(handle: number): number {
    return this.exports?.normals_len?.(handle) || 0;
  }

  uvsPtr(handle: number): number | null {
    const v = this.exports?.uvs_ptr?.(handle);
    return v === 0 ? null : v;
  }

  uvsLen(handle: number): number {
    return this.exports?.uvs_len?.(handle) || 0;
  }

  // Topology version tracking
  topologyVersion(handle: number): number {
    return this.exports?.topology_version?.(handle) || 0;
  }

  ensureTopology(handle: number): number {
    return this.exports?.ensure_topology?.(handle) || 0;
  }

  edgePairsPtr(handle: number): number | null {
    const v = this.exports?.edge_pairs_ptr?.(handle);
    return v === 0 ? null : v;
  }

  edgePairsLen(handle: number): number {
    return this.exports?.edge_pairs_len?.(handle) || 0;
  }

  // Topology data pointers
  edgeFacesPtr(handle: number): number | null {
    const v = this.exports?.edge_faces_ptr?.(handle);
    return v === 0 ? null : v;
  }

  edgeFacesLen(handle: number): number {
    return this.exports?.edge_faces_len?.(handle) || 0;
  }

  vertexFaceOffsetsPtr(handle: number): number | null {
    const v = this.exports?.vertex_face_offsets_ptr?.(handle);
    return v === 0 ? null : v;
  }

  vertexFaceOffsetsLen(handle: number): number {
    return this.exports?.vertex_face_offsets_len?.(handle) || 0;
  }

  vertexFacesPtr(handle: number): number | null {
    const v = this.exports?.vertex_faces_ptr?.(handle);
    return v === 0 ? null : v;
  }

  vertexFacesLen(handle: number): number {
    return this.exports?.vertex_faces_len?.(handle) || 0;
  }

  faceCentersPtr(handle: number): number | null {
    const v = this.exports?.face_centers_ptr?.(handle);
    return v === 0 ? null : v;
  }

  faceCentersLen(handle: number): number {
    return this.exports?.face_centers_len?.(handle) || 0;
  }

  faceNormalsPtr(handle: number): number | null {
    const v = this.exports?.face_normals_ptr?.(handle);
    return v === 0 ? null : v;
  }

  faceNormalsLen(handle: number): number {
    return this.exports?.face_normals_len?.(handle) || 0;
  }

  faceToEdgePtr(handle: number): number | null {
    const v = this.exports?.face_to_edge_ptr?.(handle);
    return v === 0 ? null : v;
  }

  faceToEdgeLen(handle: number): number {
    return this.exports?.face_to_edge_len?.(handle) || 0;
  }

  triangleFaceIdsPtr(handle: number): number | null {
    const v = this.exports?.triangle_face_ids_ptr?.(handle);
    return v === 0 ? null : v;
  }

  triangleFaceIdsLen(handle: number): number {
    return this.exports?.triangle_face_ids_len?.(handle) || 0;
  }

  faceIdsPtr(handle: number): number | null {
    const v = this.exports?.face_ids_ptr?.(handle);
    return v === 0 ? null : v;
  }

  faceIdsLen(handle: number): number {
    return this.exports?.face_ids_len?.(handle) || 0;
  }

  loopsPtr(handle: number) {
    const v = this.exports?.loops_ptr?.(handle);
    return v === 0 ? null : v;
  }

  loopsLen(handle: number) {
    return this.exports?.loops_len?.(handle) || 0;
  }

  faceCountsPtr(handle: number) {
    const v = this.exports?.face_counts_ptr?.(handle);
    return v === 0 ? null : v;
  }

  faceCountsLen(handle: number) {
    return this.exports?.face_counts_len?.(handle) || 0;
  }

  // Cleanup
  async freeMesh(handle: number): Promise<void> {
    this.exports?.free_mesh_handle?.(handle);
  }

  async readMeshDataFromHandle(handle: number): Promise<WasmMeshData> {
    const mem = this.getMemoryBuffer();
    if (!mem) {
      throw new Error('WASM memory not available');
    }

    const posPtr = this.positionsPtr(handle);
    const posLen = this.positionsLen(handle);
    if (!posPtr || !posLen) {
      throw new Error('WASM positions not present');
    }

    const idxPtr = this.indicesPtr(handle);
    const idxLen = this.indicesLen(handle);
    if (!idxPtr || !idxLen) {
      throw new Error('WASM indices not present');
    }

    const positions = new Float32Array(posLen);
    positions.set(new Float32Array(mem, posPtr, posLen));

    const indices = new Uint32Array(idxLen);
    indices.set(new Uint32Array(mem, idxPtr, idxLen));

    let normals: Float32Array | undefined;
    const nPtr = this.normalsPtr(handle);
    const nLen = this.normalsLen(handle);
    if (nPtr && nLen) {
      normals = new Float32Array(nLen);
      normals.set(new Float32Array(mem, nPtr, nLen));
    }

    let uvs: Float32Array | undefined;
    const uvPtr = this.uvsPtr(handle);
    const uvLen = this.uvsLen(handle);
    if (uvPtr && uvLen) {
      uvs = new Float32Array(uvLen);
      uvs.set(new Float32Array(mem, uvPtr, uvLen));
    }

    return { positions, indices, normals, uvs };
  }

  async readTopologyData(handle: number): Promise<{
    edgePairs: Uint32Array;
    edgeFaces: Int32Array;
    faceToEdge: Uint32Array;
    vertexFaceOffsets: Uint32Array;
    vertexFaces: Uint32Array;
    faceCenters: Float32Array;
    faceNormals: Float32Array;
    triangleFaceIds: Uint32Array;
    faceIds: Uint32Array;
    loops: Uint32Array;
    faceCounts: Uint32Array;
  }> {
    const mem = this.getMemoryBuffer();
    if (!mem) {
      throw new Error('WASM memory not available');
    }

    // Ensure topology is built
    this.ensureTopology(handle);

    const result = {
      edgePairs: new Uint32Array(0),
      edgeFaces: new Int32Array(0),
      faceToEdge: new Uint32Array(0),
      vertexFaceOffsets: new Uint32Array(0),
      vertexFaces: new Uint32Array(0),
      faceCenters: new Float32Array(0),
      faceNormals: new Float32Array(0),
      triangleFaceIds: new Uint32Array(0),
      faceIds: new Uint32Array(0),
      loops: new Uint32Array(0),
      faceCounts: new Uint32Array(0),
    };

    // Read edge pairs
    const epPtr = this.edgePairsPtr(handle);
    const epLen = this.edgePairsLen(handle);
    if (epPtr && epLen) {
      result.edgePairs = new Uint32Array(epLen);
      result.edgePairs.set(new Uint32Array(mem, epPtr, epLen));
    }

    // Read edge_faces
    const efPtr = this.edgeFacesPtr(handle);
    const efLen = this.edgeFacesLen(handle);
    if (efPtr && efLen) {
      result.edgeFaces = new Int32Array(efLen);
      result.edgeFaces.set(new Int32Array(mem, efPtr, efLen));
    }

    // Read face_to_edge
    const ftePtr = this.faceToEdgePtr(handle);
    const fteLen = this.faceToEdgeLen(handle);
    if (ftePtr && fteLen) {
      result.faceToEdge = new Uint32Array(fteLen);
      result.faceToEdge.set(new Uint32Array(mem, ftePtr, fteLen));
    }

    // Read vertex_face_offsets
    const vfoPtr = this.vertexFaceOffsetsPtr(handle);
    const vfoLen = this.vertexFaceOffsetsLen(handle);
    if (vfoPtr && vfoLen) {
      result.vertexFaceOffsets = new Uint32Array(vfoLen);
      result.vertexFaceOffsets.set(new Uint32Array(mem, vfoPtr, vfoLen));
    }

    // Read vertex_faces
    const vfPtr = this.vertexFacesPtr(handle);
    const vfLen = this.vertexFacesLen(handle);
    if (vfPtr && vfLen) {
      result.vertexFaces = new Uint32Array(vfLen);
      result.vertexFaces.set(new Uint32Array(mem, vfPtr, vfLen));
    }

    // Read face_centers
    const fcPtr = this.faceCentersPtr(handle);
    const fcLen = this.faceCentersLen(handle);
    if (fcPtr && fcLen) {
      result.faceCenters = new Float32Array(fcLen);
      result.faceCenters.set(new Float32Array(mem, fcPtr, fcLen));
    }

    // Read face_normals
    const fnPtr = this.faceNormalsPtr(handle);
    const fnLen = this.faceNormalsLen(handle);
    if (fnPtr && fnLen) {
      result.faceNormals = new Float32Array(fnLen);
      result.faceNormals.set(new Float32Array(mem, fnPtr, fnLen));
    }

    const tfPtr = this.triangleFaceIdsPtr(handle);
    const tfLen = this.triangleFaceIdsLen(handle);
    if (tfPtr && tfLen) {
      result.triangleFaceIds = new Uint32Array(tfLen);
      result.triangleFaceIds.set(new Uint32Array(mem, tfPtr, tfLen));
    }

    const fidPtr = this.faceIdsPtr(handle);
    const fidLen = this.faceIdsLen(handle);
    if (fidPtr && fidLen) {
      result.faceIds = new Uint32Array(fidLen);
      result.faceIds.set(new Uint32Array(mem, fidPtr, fidLen));
    }

    const loopsPtr = this.loopsPtr(handle);
    const loopsLen = this.loopsLen(handle);
    if (loopsPtr && loopsLen) {
      result.loops = new Uint32Array(loopsLen);
      result.loops.set(new Uint32Array(mem, loopsPtr, loopsLen));
    }

    const fcntPtr = this.faceCountsPtr(handle);
    const fcntLen = this.faceCountsLen(handle);
    if (fcntPtr && fcntLen) {
      result.faceCounts = new Uint32Array(fcntLen);
      result.faceCounts.set(new Uint32Array(mem, fcntPtr, fcntLen));
    }

    return result;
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

  /**
   * Cancel preview operation
   */
  cancelPreview(handle: number, seq: number): void {
    if (this.exports?.cancel_preview) {
      this.exports.cancel_preview(handle, seq);
    }
  }

  async getVertexAdjacentFaces(handle: number, vertexIndex: number): Promise<number[]> {
    const topology = await this.readTopologyData(handle);

    if (vertexIndex >= topology.vertexFaceOffsets.length - 1) {
      return [];
    }

    const start = topology.vertexFaceOffsets[vertexIndex];
    const end = topology.vertexFaceOffsets[vertexIndex + 1];

    return Array.from(topology.vertexFaces.slice(start, end));
  }

  private async doInit(device?: GPUDevice, queue?: GPUQueue): Promise<void> {
    try {
      const wasmPath = '/editor/assets/wasm/rust_core.js';
      const mod = await import(/* @vite-ignore */ wasmPath);

      if (typeof mod.default === 'function') {
        await mod.default();
      }

      this.wasmModule = mod;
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

  private getMemoryBuffer(): ArrayBuffer | null {
    if (!this.wasmModule) {
      return null;
    }

    const mod = this.wasmModule;

    // Try accessor function first
    if (typeof mod.wasm_memory === 'function') {
      try {
        const memObj = mod.wasm_memory();
        if (memObj?.buffer instanceof ArrayBuffer) {
          return memObj.buffer;
        }
      } catch (e) {
        /* empty */
      }
    }

    // Try common exports
    const candidates = [mod.memory, mod.wasm?.memory, mod.__wbg_memory, (window as any).wasm_bindgen?.memory];

    for (const c of candidates) {
      if (c instanceof WebAssembly.Memory) {
        return c.buffer;
      }
      if (c?.buffer instanceof ArrayBuffer) {
        return c.buffer;
      }
    }

    return null;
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
