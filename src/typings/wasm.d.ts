declare module '/assets/wasm/rust_core.js' {
  export default function init(): Promise<void>;
  export function init(): void;
  export function create_test_cube(): MeshData;
  export function create_sphere(
    radius: number,
    width_segments: number,
    height_segments: number,
  ): MeshData;

  export class MeshData {
    readonly positions: Float32Array;
    readonly indices: Uint32Array;
    readonly normals: Float32Array;
  }
}

// Global augmentation for better integration
declare global {
  interface Window {
    // Optional: expose for debugging
    wasmModule?: any;
  }
}
