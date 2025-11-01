/* tslint:disable */
/* eslint-disable */
export function wasm_memory(): any;
export function init(): void;
export function create_cube_handle(size: number): number;
export function create_sphere_handle(radius: number, width_segments: number, height_segments: number): number;
export function positions_ptr(handle: number): number;
export function positions_len(handle: number): number;
export function indices_ptr(handle: number): number;
export function indices_len(handle: number): number;
export function normals_ptr(handle: number): number;
export function normals_len(handle: number): number;
export function uvs_ptr(handle: number): number;
export function uvs_len(handle: number): number;
export function topology_version(handle: number): number;
export function ensure_topology(handle: number): number;
export function edge_pairs_ptr(handle: number): number;
export function edge_pairs_len(handle: number): number;
export function edge_faces_ptr(handle: number): number;
export function edge_faces_len(handle: number): number;
export function vertex_face_offsets_ptr(handle: number): number;
export function vertex_face_offsets_len(handle: number): number;
export function vertex_faces_ptr(handle: number): number;
export function vertex_faces_len(handle: number): number;
export function face_centers_ptr(handle: number): number;
export function face_centers_len(handle: number): number;
export function face_normals_ptr(handle: number): number;
export function face_normals_len(handle: number): number;
export function face_to_edge_ptr(handle: number): number;
export function face_to_edge_len(handle: number): number;
export function triangle_face_ids_ptr(handle: number): number;
export function triangle_face_ids_len(handle: number): number;
export function face_ids_ptr(handle: number): number;
export function face_ids_len(handle: number): number;
export function loops_ptr(handle: number): number;
export function loops_len(handle: number): number;
export function face_counts_ptr(handle: number): number;
export function face_counts_len(handle: number): number;
export function free_mesh_handle(handle: number): void;
export function run_op_preview_json(handle: number, op_name: string, selection_json: string, params_json: string, seq: number): string;
export function cancel_preview(handle: number, seq: number): void;
export function run_op_json(handle: number, op_name: string, selection_json: string, params_json: string): string;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
  readonly memory: WebAssembly.Memory;
  readonly init: () => void;
  readonly create_cube_handle: (a: number) => number;
  readonly create_sphere_handle: (a: number, b: number, c: number) => number;
  readonly positions_ptr: (a: number) => number;
  readonly positions_len: (a: number) => number;
  readonly indices_ptr: (a: number) => number;
  readonly indices_len: (a: number) => number;
  readonly normals_ptr: (a: number) => number;
  readonly normals_len: (a: number) => number;
  readonly uvs_ptr: (a: number) => number;
  readonly uvs_len: (a: number) => number;
  readonly topology_version: (a: number) => number;
  readonly ensure_topology: (a: number) => number;
  readonly edge_pairs_ptr: (a: number) => number;
  readonly edge_pairs_len: (a: number) => number;
  readonly edge_faces_ptr: (a: number) => number;
  readonly edge_faces_len: (a: number) => number;
  readonly vertex_face_offsets_ptr: (a: number) => number;
  readonly vertex_face_offsets_len: (a: number) => number;
  readonly vertex_faces_ptr: (a: number) => number;
  readonly vertex_faces_len: (a: number) => number;
  readonly face_centers_ptr: (a: number) => number;
  readonly face_centers_len: (a: number) => number;
  readonly face_normals_ptr: (a: number) => number;
  readonly face_normals_len: (a: number) => number;
  readonly face_to_edge_ptr: (a: number) => number;
  readonly face_to_edge_len: (a: number) => number;
  readonly triangle_face_ids_ptr: (a: number) => number;
  readonly triangle_face_ids_len: (a: number) => number;
  readonly face_ids_ptr: (a: number) => number;
  readonly face_ids_len: (a: number) => number;
  readonly loops_ptr: (a: number) => number;
  readonly loops_len: (a: number) => number;
  readonly face_counts_ptr: (a: number) => number;
  readonly face_counts_len: (a: number) => number;
  readonly run_op_preview_json: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number) => [number, number];
  readonly cancel_preview: (a: number, b: number) => void;
  readonly run_op_json: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => [number, number];
  readonly wasm_memory: () => any;
  readonly free_mesh_handle: (a: number) => void;
  readonly __wbindgen_free: (a: number, b: number, c: number) => void;
  readonly __wbindgen_malloc: (a: number, b: number) => number;
  readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
  readonly __wbindgen_export_3: WebAssembly.Table;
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
