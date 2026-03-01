/* tslint:disable */
/* eslint-disable */
/**
 * The `GpuTextureFormat` enum.
 *
 * *This API requires the following crate features to be activated: `GpuTextureFormat`*
 *
 * *This API is unstable and requires `--cfg=web_sys_unstable_apis` to be activated, as
 * [described in the `wasm-bindgen` guide](https://wasm-bindgen.github.io/wasm-bindgen/web-sys/unstable-apis.html)*
 */

type GpuTextureFormat = "r8unorm" | "r8snorm" | "r8uint" | "r8sint" | "r16uint" | "r16sint" | "r16float" | "rg8unorm" | "rg8snorm" | "rg8uint" | "rg8sint" | "r32uint" | "r32sint" | "r32float" | "rg16uint" | "rg16sint" | "rg16float" | "rgba8unorm" | "rgba8unorm-srgb" | "rgba8snorm" | "rgba8uint" | "rgba8sint" | "bgra8unorm" | "bgra8unorm-srgb" | "rgb9e5ufloat" | "rgb10a2uint" | "rgb10a2unorm" | "rg11b10ufloat" | "rg32uint" | "rg32sint" | "rg32float" | "rgba16uint" | "rgba16sint" | "rgba16float" | "rgba32uint" | "rgba32sint" | "rgba32float" | "stencil8" | "depth16unorm" | "depth24plus" | "depth24plus-stencil8" | "depth32float" | "depth32float-stencil8" | "bc1-rgba-unorm" | "bc1-rgba-unorm-srgb" | "bc2-rgba-unorm" | "bc2-rgba-unorm-srgb" | "bc3-rgba-unorm" | "bc3-rgba-unorm-srgb" | "bc4-r-unorm" | "bc4-r-snorm" | "bc5-rg-unorm" | "bc5-rg-snorm" | "bc6h-rgb-ufloat" | "bc6h-rgb-float" | "bc7-rgba-unorm" | "bc7-rgba-unorm-srgb" | "etc2-rgb8unorm" | "etc2-rgb8unorm-srgb" | "etc2-rgb8a1unorm" | "etc2-rgb8a1unorm-srgb" | "etc2-rgba8unorm" | "etc2-rgba8unorm-srgb" | "eac-r11unorm" | "eac-r11snorm" | "eac-rg11unorm" | "eac-rg11snorm" | "astc-4x4-unorm" | "astc-4x4-unorm-srgb" | "astc-5x4-unorm" | "astc-5x4-unorm-srgb" | "astc-5x5-unorm" | "astc-5x5-unorm-srgb" | "astc-6x5-unorm" | "astc-6x5-unorm-srgb" | "astc-6x6-unorm" | "astc-6x6-unorm-srgb" | "astc-8x5-unorm" | "astc-8x5-unorm-srgb" | "astc-8x6-unorm" | "astc-8x6-unorm-srgb" | "astc-8x8-unorm" | "astc-8x8-unorm-srgb" | "astc-10x5-unorm" | "astc-10x5-unorm-srgb" | "astc-10x6-unorm" | "astc-10x6-unorm-srgb" | "astc-10x8-unorm" | "astc-10x8-unorm-srgb" | "astc-10x10-unorm" | "astc-10x10-unorm-srgb" | "astc-12x10-unorm" | "astc-12x10-unorm-srgb" | "astc-12x12-unorm" | "astc-12x12-unorm-srgb";

export function allocate_resources_for_tape(tape_json: string): string;

export function compile_graph(graph_json: string): string;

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

export function get_node_by_label(label: string): string;

export function get_registry_schema(): string;

export function get_shader_source(opcode: number): string;

export function init_engine(device: GPUDevice, queue: GPUQueue): Promise<void>;

export function list_category_names(domain_name: string): string;

export function list_domain_names(): string;

export function list_node_names(category_name: string): string;

export function render_frame(proj: Float32Array, view: Float32Array): void;

export function run_op_json(handle: number, op_name: string, selection_json: string, params_json: string): string;

export function run_op_preview_json(handle: number, op_name: string, selection_json: string, params_json: string, seq: number): string;

export function run_tape(tape_json: string): void;

export function set_canvas_context(ctx: GPUCanvasContext, format: GpuTextureFormat, width: number, height: number): void;

export function set_mesh_buffers(handle: number, pos: GPUBuffer, norm: GPUBuffer, uv: GPUBuffer, index: GPUBuffer, vertex_count: number, index_count: number): void;

export function set_shading_mode(mode: string): void;

export function triangle_face_ids_len(handle: number): number;

export function triangle_face_ids_ptr(handle: number): number;

export function update_model_matrix(_handle: number, _mat: Float32Array): void;

export function upload_matcap(rgba: Uint8Array, width: number, height: number): void;

export function vertex_face_offsets_len(handle: number): number;

export function vertex_face_offsets_ptr(handle: number): number;

export function vertex_faces_len(handle: number): number;

export function vertex_faces_ptr(handle: number): number;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly allocate_resources_for_tape: (a: number, b: number) => [number, number, number, number];
    readonly compile_graph: (a: number, b: number) => [number, number, number, number];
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
    readonly get_node_by_label: (a: number, b: number) => [number, number];
    readonly get_registry_schema: () => [number, number];
    readonly get_shader_source: (a: number) => [number, number];
    readonly init_engine: (a: any, b: any) => any;
    readonly list_category_names: (a: number, b: number) => [number, number];
    readonly list_domain_names: () => [number, number];
    readonly list_node_names: (a: number, b: number) => [number, number];
    readonly render_frame: (a: any, b: any) => [number, number];
    readonly run_op_json: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => [number, number];
    readonly run_op_preview_json: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number) => [number, number];
    readonly run_tape: (a: number, b: number) => [number, number];
    readonly set_canvas_context: (a: any, b: number, c: number, d: number) => [number, number];
    readonly set_mesh_buffers: (a: number, b: any, c: any, d: any, e: any, f: number, g: number) => void;
    readonly set_shading_mode: (a: number, b: number) => [number, number];
    readonly triangle_face_ids_len: (a: number) => number;
    readonly triangle_face_ids_ptr: (a: number) => number;
    readonly update_model_matrix: (a: number, b: any) => void;
    readonly upload_matcap: (a: any, b: number, c: number) => [number, number];
    readonly vertex_face_offsets_len: (a: number) => number;
    readonly vertex_face_offsets_ptr: (a: number) => number;
    readonly vertex_faces_len: (a: number) => number;
    readonly vertex_faces_ptr: (a: number) => number;
    readonly free_mesh_handle: (a: number) => void;
    readonly wasm_bindgen__closure__destroy__hce9969e81045dabd: (a: number, b: number) => void;
    readonly wasm_bindgen__convert__closures_____invoke__h26eb515268696d20: (a: number, b: number, c: any, d: any) => void;
    readonly wasm_bindgen__convert__closures_____invoke__h282eb8fc8c1d72b4: (a: number, b: number, c: any) => void;
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_exn_store: (a: number) => void;
    readonly __externref_table_alloc: () => number;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __externref_table_dealloc: (a: number) => void;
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
