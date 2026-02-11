/* tslint:disable */
/* eslint-disable */

export function edge_faces_len(handle: number): number;

export function edge_faces_ptr(handle: number): number;

export function edge_pairs_len(handle: number): number;

export function edge_pairs_ptr(handle: number): number;

export function ensure_topology(handle: number): number;

export function face_centers_len(handle: number): number;

export function face_centers_ptr(handle: number): number;

export function face_ids_len(handle: number): number;

export function face_ids_ptr(handle: number): number;

export function face_normals_len(handle: number): number;

export function face_normals_ptr(handle: number): number;

export function face_to_edge_len(handle: number): number;

export function face_to_edge_ptr(handle: number): number;

export function free_mesh_handle(handle: number): void;

export function init_engine(device: GPUDevice, queue: GPUQueue): Promise<void>;

export function run_op_json(handle: number, op_name: string, selection_json: string, params_json: string): string;

export function run_op_preview_json(handle: number, op_name: string, selection_json: string, params_json: string, seq: number): string;

export function set_mesh_buffers(handle: number, pos: GPUBuffer, norm: GPUBuffer, uv: GPUBuffer, vertex_count: number): void;

export function triangle_face_ids_len(handle: number): number;

export function triangle_face_ids_ptr(handle: number): number;

export function vertex_face_offsets_len(handle: number): number;

export function vertex_face_offsets_ptr(handle: number): number;

export function vertex_faces_len(handle: number): number;

export function vertex_faces_ptr(handle: number): number;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly edge_faces_len: (a: number) => number;
    readonly edge_faces_ptr: (a: number) => number;
    readonly edge_pairs_len: (a: number) => number;
    readonly edge_pairs_ptr: (a: number) => number;
    readonly ensure_topology: (a: number) => number;
    readonly face_centers_len: (a: number) => number;
    readonly face_centers_ptr: (a: number) => number;
    readonly face_ids_len: (a: number) => number;
    readonly face_ids_ptr: (a: number) => number;
    readonly face_normals_len: (a: number) => number;
    readonly face_normals_ptr: (a: number) => number;
    readonly face_to_edge_len: (a: number) => number;
    readonly face_to_edge_ptr: (a: number) => number;
    readonly init_engine: (a: any, b: any) => any;
    readonly run_op_json: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => [number, number];
    readonly run_op_preview_json: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number) => [number, number];
    readonly set_mesh_buffers: (a: number, b: any, c: any, d: any, e: number) => void;
    readonly triangle_face_ids_len: (a: number) => number;
    readonly triangle_face_ids_ptr: (a: number) => number;
    readonly vertex_face_offsets_len: (a: number) => number;
    readonly vertex_face_offsets_ptr: (a: number) => number;
    readonly vertex_faces_len: (a: number) => number;
    readonly vertex_faces_ptr: (a: number) => number;
    readonly free_mesh_handle: (a: number) => void;
    readonly wasm_bindgen__closure__destroy__hba90aeef2d364dd1: (a: number, b: number) => void;
    readonly wasm_bindgen__convert__closures_____invoke__h4be72c1cb78f142a: (a: number, b: number, c: any, d: any) => void;
    readonly wasm_bindgen__convert__closures_____invoke__h2d46dbdb65275e90: (a: number, b: number, c: any) => void;
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_exn_store: (a: number) => void;
    readonly __externref_table_alloc: () => number;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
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
