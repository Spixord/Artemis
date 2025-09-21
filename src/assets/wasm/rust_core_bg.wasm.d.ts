/* tslint:disable */
/* eslint-disable */
export const memory: WebAssembly.Memory;
export const create_cube_handle: () => number;
export const create_sphere_handle: (a: number, b: number, c: number) => number;
export const create_cube_quad_handle: () => number;
export const create_sphere_quad_handle: (a: number, b: number, c: number) => number;
export const positions_ptr: (a: number) => number;
export const positions_len: (a: number) => number;
export const indices_ptr: (a: number) => number;
export const indices_len: (a: number) => number;
export const normals_ptr: (a: number) => number;
export const normals_len: (a: number) => number;
export const quad_positions_ptr: (a: number) => number;
export const quad_positions_len: (a: number) => number;
export const quad_indices_ptr: (a: number) => number;
export const quad_indices_len: (a: number) => number;
export const quad_face_normals_ptr: (a: number) => number;
export const quad_face_normals_len: (a: number) => number;
export const init: () => void;
export const free_mesh_handle: (a: number) => void;
export const free_quad_mesh_handle: (a: number) => void;
export const __wbindgen_export_0: WebAssembly.Table;
export const __wbindgen_start: () => void;
