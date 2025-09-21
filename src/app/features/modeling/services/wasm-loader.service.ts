import { Injectable } from '@angular/core';

export interface WasmMeshData {
  positions: Float32Array;
  indices: Uint32Array;
  normals?: Float32Array;
}

export interface WasmQuadMeshData {
  positions: Float32Array;
  quadIndices: Uint32Array; // groups of 4 indices per quad
  faceNormals?: Float32Array; // 3 floats per quad face
}

@Injectable({
  providedIn: 'root',
})
export class WasmLoaderService {
  private wasmModule: any = null;
  private initialized = false;

  // Path to wasm-pack generated JS entry
  private readonly wasmPath = '/editor/assets/wasm/rust_core.js';

  /** Initialize the WASM module. */
  async init(): Promise<void> {
    if (this.initialized) return;

    try {
      const imported = await import(/* @vite-ignore */ this.wasmPath);
      const initFn = imported.default ?? imported;
      this.wasmModule = await initFn();
      if (this.wasmModule.init) {
        this.wasmModule.init();
      }
      this.initialized = true;
    } catch (err) {
      console.error('WasmLoaderService.init error', err);
      throw err;
    }
  }

  isInitialized(): boolean {
    return this.initialized;
  }

  /** -------- Handle-based creation -------- */

  async createCubeHandle(): Promise<number> {
    if (!this.initialized) await this.init();
    if (!this.wasmModule) throw new Error('WASM module not loaded');
    const fn =
      this.wasmModule.create_cube_handle ?? this.wasmModule.createCubeHandle;
    if (typeof fn !== 'function') {
      throw new Error('WASM export create_test_cube_handle not found');
    }
    return Number(fn());
  }

  async createCubeQuadHandle(): Promise<number> {
    if (!this.initialized) await this.init();
    if (!this.wasmModule) throw new Error('WASM module not loaded');
    const fn =
      this.wasmModule.create_cube_quad_handle ??
      this.wasmModule.createCubeQuadHandle;
    if (typeof fn !== 'function') {
      throw new Error('WASM export create_cube_quad_handle not found');
    }
    return Number(fn());
  }

  async createSphereHandle(
    radius = 1,
    widthSegments = 32,
    heightSegments = 16,
  ): Promise<number> {
    if (!this.initialized) await this.init();
    if (!this.wasmModule) throw new Error('WASM module not loaded');
    const fn =
      this.wasmModule.create_sphere_handle ??
      this.wasmModule.createSphereHandle;
    if (typeof fn !== 'function') {
      throw new Error('WASM export create_sphere_handle not found');
    }
    return Number(fn(radius, widthSegments, heightSegments));
  }

  async createSphereQuadHandle(
    radius = 1,
    widthSegments = 32,
    heightSegments = 16,
  ): Promise<number> {
    if (!this.initialized) await this.init();
    if (!this.wasmModule) throw new Error('WASM module not loaded');
    const fn =
      this.wasmModule.create_sphere_quad_handle ??
      this.wasmModule.createSphereQuadHandle;
    if (typeof fn !== 'function') {
      throw new Error('WASM export create_sphere_quad_handle not found');
    }
    return Number(fn(radius, widthSegments, heightSegments));
  }

  /** -------- Pointer / length getters (values are element counts, ptrs are byte offsets) -------- */

  positionsPtr(handle: number): number {
    this.assertInitialized();
    const fn = this.wasmModule.positions_ptr ?? this.wasmModule.positionsPtr;
    if (typeof fn !== 'function')
      throw new Error('WASM export positions_ptr not found');
    return Number(fn(handle));
  }

  positionsLen(handle: number): number {
    this.assertInitialized();
    const fn = this.wasmModule.positions_len ?? this.wasmModule.positionsLen;
    if (typeof fn !== 'function')
      throw new Error('WASM export positions_len not found');
    return Number(fn(handle));
  }

  indicesPtr(handle: number): number {
    this.assertInitialized();
    const fn = this.wasmModule.indices_ptr ?? this.wasmModule.indicesPtr;
    if (typeof fn !== 'function')
      throw new Error('WASM export indices_ptr not found');
    return Number(fn(handle));
  }

  indicesLen(handle: number): number {
    this.assertInitialized();
    const fn = this.wasmModule.indices_len ?? this.wasmModule.indicesLen;
    if (typeof fn !== 'function')
      throw new Error('WASM export indices_len not found');
    return Number(fn(handle));
  }

  normalsPtr(handle: number): number {
    this.assertInitialized();
    const fn = this.wasmModule.normals_ptr ?? this.wasmModule.normalsPtr;
    if (typeof fn !== 'function') return 0;
    return Number(fn(handle));
  }

  normalsLen(handle: number): number {
    this.assertInitialized();
    const fn = this.wasmModule.normals_len ?? this.wasmModule.normalsLen;
    if (typeof fn !== 'function') return 0;
    return Number(fn(handle));
  }

  // Quad mesh accessors
  quadPositionsPtr(handle: number): number {
    this.assertInitialized();
    const fn =
      this.wasmModule.quad_positions_ptr ?? this.wasmModule.quadPositionsPtr;
    if (typeof fn !== 'function')
      throw new Error('WASM export quad_positions_ptr not found');
    return Number(fn(handle));
  }

  quadPositionsLen(handle: number): number {
    this.assertInitialized();
    const fn =
      this.wasmModule.quad_positions_len ?? this.wasmModule.quadPositionsLen;
    if (typeof fn !== 'function')
      throw new Error('WASM export quad_positions_len not found');
    return Number(fn(handle));
  }

  quadIndicesPtr(handle: number): number {
    this.assertInitialized();
    const fn =
      this.wasmModule.quad_indices_ptr ?? this.wasmModule.quadIndicesPtr;
    if (typeof fn !== 'function')
      throw new Error('WASM export quad_indices_ptr not found');
    return Number(fn(handle));
  }

  quadIndicesLen(handle: number): number {
    this.assertInitialized();
    const fn =
      this.wasmModule.quad_indices_len ?? this.wasmModule.quadIndicesLen;
    if (typeof fn !== 'function')
      throw new Error('WASM export quad_indices_len not found');
    return Number(fn(handle));
  }

  quadFaceNormalsPtr(handle: number): number {
    this.assertInitialized();
    const fn =
      this.wasmModule.quad_face_normals_ptr ??
      this.wasmModule.quadFaceNormalsPtr;
    if (typeof fn !== 'function') return 0;
    return Number(fn(handle));
  }

  quadFaceNormalsLen(handle: number): number {
    this.assertInitialized();
    const fn =
      this.wasmModule.quad_face_normals_len ??
      this.wasmModule.quadFaceNormalsLen;
    if (typeof fn !== 'function') return 0;
    return Number(fn(handle));
  }

  /** Free a mesh handle in WASM. */
  async freeMesh(handle: number): Promise<void> {
    this.assertInitialized();
    const fn = this.wasmModule.free_mesh ?? this.wasmModule.freeMesh;
    if (typeof fn !== 'function') {
      console.warn('WASM free_mesh not found for handle', handle);
      return;
    }
    // free may be synchronous
    const res = fn(handle);
    if (res instanceof Promise) await res;
  }

  /** Free a quad mesh handle in WASM. */
  async freeQuadMesh(handle: number): Promise<void> {
    this.assertInitialized();
    const fn = this.wasmModule.free_quad_mesh ?? this.wasmModule.freeQuadMesh;
    if (typeof fn !== 'function') {
      console.warn('WASM free_quad_mesh not found for handle', handle);
      return;
    }
    const res = fn(handle);
    if (res instanceof Promise) await res;
  }

  /** Return the wasm memory ArrayBuffer */
  getMemoryBuffer(): ArrayBuffer {
    const mem = this.wasmModule.memory ?? this.wasmModule.wasmMemory ?? null;
    return mem.buffer;
  }

  async createMeshCopyFromHandle(handle: number): Promise<WasmMeshData> {
    this.assertInitialized();
    const mem = this.getMemoryBuffer();

    const posPtr = this.positionsPtr(handle);
    const posLen = this.positionsLen(handle);
    if (posLen <= 0) {
      await this.freeMesh(handle);
      throw new Error('Invalid positions length from WASM');
    }
    const idxPtr = this.indicesPtr(handle);
    const idxLen = this.indicesLen(handle);
    if (idxLen <= 0) {
      await this.freeMesh(handle);
      throw new Error('Invalid indices length from WASM');
    }

    // posPtr/idxPtr are byte offsets; create views
    const positionsView = new Float32Array(mem, posPtr, posLen);
    const positions = new Float32Array(posLen);
    positions.set(positionsView);

    const indicesView = new Uint32Array(mem, idxPtr, idxLen);
    const indices = new Uint32Array(idxLen);
    indices.set(indicesView);

    // normals
    const nPtr = this.normalsPtr(handle);
    const nLen = this.normalsLen(handle);
    let normals: Float32Array | undefined;
    if (nLen > 0 && nPtr > 0) {
      const normalsView = new Float32Array(mem, nPtr, nLen);
      normals = new Float32Array(nLen);
      normals.set(normalsView);
    }

    await this.freeMesh(handle);
    return { positions, indices, normals };
  }

  async createQuadMeshCopyFromHandle(
    handle: number,
  ): Promise<WasmQuadMeshData> {
    this.assertInitialized();
    const mem = this.getMemoryBuffer();

    const posPtr = this.quadPositionsPtr(handle);
    const posLen = this.quadPositionsLen(handle);
    if (posLen <= 0) {
      await this.freeQuadMesh(handle);
      throw new Error('Invalid quad positions length from WASM');
    }
    const idxPtr = this.quadIndicesPtr(handle);
    const idxLen = this.quadIndicesLen(handle);
    if (idxLen <= 0) {
      await this.freeQuadMesh(handle);
      throw new Error('Invalid quad indices length from WASM');
    }

    // posPtr/idxPtr are byte offsets; create views
    const positionsView = new Float32Array(mem, posPtr, posLen);
    const positions = new Float32Array(posLen);
    positions.set(positionsView);

    const quadIndicesView = new Uint32Array(mem, idxPtr, idxLen);
    const quadIndices = new Uint32Array(idxLen);
    quadIndices.set(quadIndicesView);

    // face normals
    const nPtr = this.quadFaceNormalsPtr(handle);
    const nLen = this.quadFaceNormalsLen(handle);
    let faceNormals: Float32Array | undefined;
    if (nLen > 0 && nPtr > 0) {
      const normalsView = new Float32Array(mem, nPtr, nLen);
      faceNormals = new Float32Array(nLen);
      faceNormals.set(normalsView);
    }

    await this.freeQuadMesh(handle);
    return { positions, quadIndices, faceNormals };
  }

  /** Internal helper */
  private assertInitialized(): void {
    if (!this.initialized || !this.wasmModule)
      throw new Error('WASM module not initialized.');
  }
}
