import { Injectable } from '@angular/core';

export interface WasmMeshData {
  positions: Float32Array;
  indices: Uint32Array;
  normals?: Float32Array;
  uvs?: Float32Array;
}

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

  async init(): Promise<void> {
    if (this.initialized) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = this.doInit();
    return this.initPromise;
  }

  private async doInit(): Promise<void> {
    try {
      const wasmPath = '/editor/assets/wasm/rust_core.js';
      const mod = await import(/* @vite-ignore */ wasmPath);

      if (typeof mod.default === 'function') {
        await mod.default();
      }

      this.wasmModule = mod;
      this.exports = mod;

      if (typeof mod.init === 'function') {
        mod.init();
      }

      this.initialized = true;
      console.log('WASM initialized');
    } catch (err) {
      this.initPromise = null;
      console.error('WASM init failed', err);
      throw err;
    }
  }

  isInitialized(): boolean {
    return this.initialized;
  }

  getModule(): any {
    if (!this.initialized) throw new Error('WASM not initialized');
    return this.exports;
  }

  private getMemoryBuffer(): ArrayBuffer | null {
    if (!this.wasmModule) return null;

    const mod = this.wasmModule;

    // Try accessor function first
    if (typeof mod.wasm_memory === 'function') {
      try {
        const memObj = mod.wasm_memory();
        if (memObj?.buffer instanceof ArrayBuffer) return memObj.buffer;
      } catch (e) {}
    }

    // Try common exports
    const candidates = [
      mod.memory,
      mod.wasm?.memory,
      mod.__wbg_memory,
      (window as any).wasm_bindgen?.memory,
    ];

    for (const c of candidates) {
      if (c instanceof WebAssembly.Memory) return c.buffer;
      if (c?.buffer instanceof ArrayBuffer) return c.buffer;
    }

    return null;
  }

  // Handle creation
  async createCubeHandle(size = 1): Promise<number> {
    if (!this.exports?.create_cube_handle) {
      throw new Error('WASM: create_cube_handle not exported');
    }
    return this.exports.create_cube_handle(size);
  }

  async createSphereHandle(
    radius = 1,
    widthSegments = 32,
    heightSegments = 16,
  ): Promise<number> {
    if (!this.exports?.create_sphere_handle) {
      throw new Error('WASM: create_sphere_handle not exported');
    }
    return this.exports.create_sphere_handle(
      radius,
      widthSegments,
      heightSegments,
    );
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

  edgePairsPtr(handle: number): number | null {
    const v = this.exports?.edge_pairs_ptr?.(handle);
    return v === 0 ? null : v;
  }

  edgePairsLen(handle: number): number {
    return this.exports?.edge_pairs_len?.(handle) || 0;
  }

  // Cleanup
  async freeMesh(handle: number): Promise<void> {
    this.exports?.free_mesh_handle?.(handle);
  }

  async freeEdgeBuffer(handle: number): Promise<void> {
    this.exports?.free_edge_buffer_for_handle?.(handle);
  }

  async readMeshDataFromHandle(handle: number): Promise<WasmMeshData> {
    const mem = this.getMemoryBuffer();
    if (!mem) throw new Error('WASM memory not available');

    const posPtr = this.positionsPtr(handle);
    const posLen = this.positionsLen(handle);
    if (!posPtr || !posLen) throw new Error('WASM positions not present');

    const idxPtr = this.indicesPtr(handle);
    const idxLen = this.indicesLen(handle);
    if (!idxPtr || !idxLen) throw new Error('WASM indices not present');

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

  async readEdgePairsAndFree(handle: number): Promise<Uint32Array> {
    const mem = this.getMemoryBuffer();
    if (!mem) throw new Error('WASM memory not available');

    const ptr = this.edgePairsPtr(handle);
    const len = this.edgePairsLen(handle);
    if (!ptr || !len) return new Uint32Array(0);

    const copy = new Uint32Array(len);
    copy.set(new Uint32Array(mem, ptr, len));

    await this.freeEdgeBuffer(handle);
    return copy;
  }
}
