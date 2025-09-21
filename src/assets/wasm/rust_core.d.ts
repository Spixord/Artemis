/* tslint:disable */
/* eslint-disable */
export function init(): void;
export function create_cube_handle(): number;
export function create_sphere_handle(radius: number, width_segments: number, height_segments: number): number;
export function create_cube_quad_handle(): number;
export function create_sphere_quad_handle(radius: number, width_segments: number, height_segments: number): number;
export function positions_ptr(handle: number): number;
export function positions_len(handle: number): number;
export function indices_ptr(handle: number): number;
export function indices_len(handle: number): number;
export function normals_ptr(handle: number): number;
export function normals_len(handle: number): number;
export function quad_positions_ptr(handle: number): number;
export function quad_positions_len(handle: number): number;
export function quad_indices_ptr(handle: number): number;
export function quad_indices_len(handle: number): number;
export function quad_face_normals_ptr(handle: number): number;
export function quad_face_normals_len(handle: number): number;
export function free_mesh_handle(handle: number): void;
export function free_quad_mesh_handle(handle: number): void;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
  readonly memory: WebAssembly.Memory;
  readonly create_cube_handle: () => number;
  readonly create_sphere_handle: (a: number, b: number, c: number) => number;
  readonly create_cube_quad_handle: () => number;
  readonly create_sphere_quad_handle: (a: number, b: number, c: number) => number;
  readonly positions_ptr: (a: number) => number;
  readonly positions_len: (a: number) => number;
  readonly indices_ptr: (a: number) => number;
  readonly indices_len: (a: number) => number;
  readonly normals_ptr: (a: number) => number;
  readonly normals_len: (a: number) => number;
  readonly quad_positions_ptr: (a: number) => number;
  readonly quad_positions_len: (a: number) => number;
  readonly quad_indices_ptr: (a: number) => number;
  readonly quad_indices_len: (a: number) => number;
  readonly quad_face_normals_ptr: (a: number) => number;
  readonly quad_face_normals_len: (a: number) => number;
  readonly init: () => void;
  readonly free_mesh_handle: (a: number) => void;
  readonly free_quad_mesh_handle: (a: number) => void;
  readonly __wbindgen_export_0: WebAssembly.Table;
  readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;
/**
* Instantiates the given `module`, which can either be bytes or
* a precompiled `WebAssembly.Module`.
*
* @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
*
* @returns {InitOutput}
*/
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
* If `module_or_path` is {RequestInfo} or {URL}, makes a request and
* for everything else, calls `WebAssembly.instantiate` directly.
*
* @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
*
* @returns {Promise<InitOutput>}
*/
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
