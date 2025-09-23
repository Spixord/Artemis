/* tslint:disable */
/* eslint-disable */
export const memory: WebAssembly.Memory;
export const create_cube_handle: (a: number) => number;
export const create_sphere_handle: (a: number, b: number, c: number) => number;
export const positions_ptr: (a: number) => number;
export const positions_len: (a: number) => number;
export const indices_ptr: (a: number) => number;
export const indices_len: (a: number) => number;
export const normals_ptr: (a: number) => number;
export const normals_len: (a: number) => number;
export const uvs_ptr: (a: number) => number;
export const uvs_len: (a: number) => number;
export const edge_pairs_ptr: (a: number) => number;
export const edge_pairs_len: (a: number) => number;
export const init: () => void;
export const wasm_memory: () => any;
export const free_edge_buffer_for_handle: (a: number) => void;
export const free_mesh_handle: (a: number) => void;
export const __wbindgen_export_0: WebAssembly.Table;
export const __wbindgen_start: () => void;
