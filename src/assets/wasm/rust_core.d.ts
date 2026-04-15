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

export function clear_selection_indices(node_id: number): void;

export function compile_graph(graph_json: string): void;

export function dispatch_pick_overlay(mesh_handle: number, pixel_x: number, pixel_y: number): void;

export function finish_pick_overlay(mesh_handle: number, additive: boolean): number;

export function get_active_output_handle(): number;

export function get_mesh_for_node(node_id: number): number;

export function get_node_by_label(label: string): string;

export function get_node_for_mesh(mesh_handle: number): number;

export function get_overlay_mode(mesh_handle: number): number;

/**
 * Returns the current selection as a Uint32Array of element indices for the given mesh.
 */
export function get_overlay_selection(mesh_handle: number): Uint32Array;

export function get_registry_schema(): string;

export function get_selection_indices(node_id: number): Uint32Array;

export function get_shader_source(opcode: number): string;

export function init_engine(device: GPUDevice, queue: GPUQueue): Promise<void>;

export function list_category_names(domain_name: string): string;

export function list_domain_names(): string;

export function list_node_names(category_name: string): string;

export function map_pick_readback(mesh_handle: number): Promise<any>;

export function patch_node_value(node_id: number, port: number, value_json: string): boolean;

export function pick_object(ndc_x: number, ndc_y: number, proj: Float32Array, view: Float32Array): number;

export function pin_node_mesh(node_id: number, mesh_handle: number): void;

export function remove_overlay(mesh_handle: number): void;

export function render_frame(proj: Float32Array, view: Float32Array): void;

export function run_tape(): void;

export function set_canvas_context(ctx: GPUCanvasContext, format: GpuTextureFormat, width: number, height: number): void;

export function set_edit_mode(active: boolean): void;

export function set_mesh_buffers(handle: number, pos: GPUBuffer, norm: GPUBuffer, uv: GPUBuffer, index: GPUBuffer, vertex_count: number, index_count: number): void;

export function set_outline_params(outline_px: number, red: number, green: number, blue: number, alpha: number): void;

export function set_overlay_mode(mesh_handle: number, mode: number): void;

export function set_selected_handle(handle: number): void;

export function set_selection_indices(node_id: number, indices: Uint32Array): void;

export function set_shading_mode(mode: string): void;

export function set_source_mesh(handle: number): void;

export function upload_matcap(rgba: Uint8Array, width: number, height: number): void;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly clear_selection_indices: (a: number) => void;
    readonly compile_graph: (a: number, b: number) => [number, number];
    readonly dispatch_pick_overlay: (a: number, b: number, c: number) => [number, number];
    readonly finish_pick_overlay: (a: number, b: number) => number;
    readonly get_mesh_for_node: (a: number) => number;
    readonly get_node_by_label: (a: number, b: number) => [number, number];
    readonly get_node_for_mesh: (a: number) => number;
    readonly get_overlay_mode: (a: number) => number;
    readonly get_overlay_selection: (a: number) => any;
    readonly get_registry_schema: () => [number, number];
    readonly get_selection_indices: (a: number) => any;
    readonly get_shader_source: (a: number) => [number, number];
    readonly init_engine: (a: any, b: any) => any;
    readonly list_category_names: (a: number, b: number) => [number, number];
    readonly list_domain_names: () => [number, number];
    readonly list_node_names: (a: number, b: number) => [number, number];
    readonly map_pick_readback: (a: number) => [number, number, number];
    readonly patch_node_value: (a: number, b: number, c: number, d: number) => number;
    readonly pick_object: (a: number, b: number, c: any, d: any) => number;
    readonly render_frame: (a: any, b: any) => [number, number];
    readonly run_tape: () => [number, number];
    readonly set_canvas_context: (a: any, b: number, c: number, d: number) => [number, number];
    readonly set_edit_mode: (a: number) => void;
    readonly set_mesh_buffers: (a: number, b: any, c: any, d: any, e: any, f: number, g: number) => void;
    readonly set_overlay_mode: (a: number, b: number) => void;
    readonly set_selection_indices: (a: number, b: any) => void;
    readonly set_shading_mode: (a: number, b: number) => [number, number];
    readonly upload_matcap: (a: any, b: number, c: number) => [number, number];
    readonly pin_node_mesh: (a: number, b: number) => void;
    readonly set_outline_params: (a: number, b: number, c: number, d: number, e: number) => void;
    readonly remove_overlay: (a: number) => void;
    readonly set_selected_handle: (a: number) => void;
    readonly set_source_mesh: (a: number) => void;
    readonly get_active_output_handle: () => number;
    readonly wasm_bindgen__closure__destroy__h82a0ac3efdb83529: (a: number, b: number) => void;
    readonly wasm_bindgen__convert__closures_____invoke__h0af2b16fc2c7e554: (a: number, b: number, c: any, d: any) => void;
    readonly wasm_bindgen__convert__closures_____invoke__h0f4651e8146ac12a: (a: number, b: number, c: any) => void;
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
