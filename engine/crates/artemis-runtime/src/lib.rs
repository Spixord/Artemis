mod builtins;

use artemis_core as core;

use js_sys::{Float32Array, Uint8Array, Uint32Array};
use wasm_bindgen::prelude::*;
use web_sys::{GpuBuffer, GpuCanvasContext, GpuDevice, GpuQueue, GpuTextureFormat};

pub use artemis_core::*;

#[wasm_bindgen]
pub async fn init_engine(device: GpuDevice, queue: GpuQueue) {
    builtins::link();

    core::init_engine(device, queue).await;
}

#[wasm_bindgen]
pub fn get_registry_schema() -> String {
    core::get_registry_schema()
}

#[wasm_bindgen]
pub fn get_node_by_label(label: &str) -> String {
    core::get_node_by_label(label)
}

#[wasm_bindgen]
pub fn get_shader_source(opcode: u32) -> String {
    core::get_shader_source(opcode)
}

#[wasm_bindgen]
pub fn list_domain_names() -> String {
    core::list_domain_names()
}

#[wasm_bindgen]
pub fn list_category_names(domain_name: &str) -> String {
    core::list_category_names(domain_name)
}

#[wasm_bindgen]
pub fn list_node_names(category_name: &str) -> String {
    core::list_node_names(category_name)
}

#[wasm_bindgen]
pub fn set_canvas_context(
    viewport_id: u32,
    ctx: GpuCanvasContext,
    format: GpuTextureFormat,
    width: u32,
    height: u32,
) -> Result<(), JsValue> {
    core::set_canvas_context(viewport_id, ctx, format, width, height)
}

#[wasm_bindgen]
pub fn on_canvas_resize(viewport_id: u32, width: u32, height: u32) -> Result<(), JsValue> {
    core::on_canvas_resize(viewport_id, width, height)
}

#[wasm_bindgen]
pub fn set_mesh_buffers(
    handle: u32,
    pos: GpuBuffer,
    norm: GpuBuffer,
    uv: GpuBuffer,
    tangent: GpuBuffer,
    index: GpuBuffer,
    vertex_count: u32,
    index_count: u32,
) {
    core::set_mesh_buffers(
        handle,
        pos,
        norm,
        uv,
        tangent,
        index,
        vertex_count,
        index_count,
    );
}

#[wasm_bindgen]
pub fn upload_matcap(rgba: &Uint8Array, width: u32, height: u32) -> Result<(), JsValue> {
    core::upload_matcap(rgba, width, height)
}

#[wasm_bindgen]
pub fn render_frame(
    viewport_id: u32,
    proj: &Float32Array,
    view: &Float32Array,
) -> Result<(), JsValue> {
    core::render_frame(viewport_id, proj, view)
}

#[wasm_bindgen]
pub fn set_shading_mode(mode: &str) -> Result<(), JsValue> {
    core::set_shading_mode(mode)
}

#[wasm_bindgen]
pub fn upload_material_shader(
    material_id: u32,
    fragment_wgsl: String,
    manifest_json: String,
) -> Result<(), JsValue> {
    core::upload_material_shader(material_id, fragment_wgsl, manifest_json)
}

#[wasm_bindgen]
pub fn update_material_f32(material_id: u32, name: String, value: f32) -> Result<(), JsValue> {
    core::update_material_f32(material_id, name, value)
}

#[wasm_bindgen]
pub fn update_material_i32(material_id: u32, name: String, value: i32) -> Result<(), JsValue> {
    core::update_material_i32(material_id, name, value)
}

#[wasm_bindgen]
pub fn update_material_u32(material_id: u32, name: String, value: u32) -> Result<(), JsValue> {
    core::update_material_u32(material_id, name, value)
}

#[wasm_bindgen]
pub fn update_material_vec3(
    material_id: u32,
    name: String,
    x: f32,
    y: f32,
    z: f32,
) -> Result<(), JsValue> {
    core::update_material_vec3(material_id, name, x, y, z)
}

#[wasm_bindgen]
pub fn update_material_mat4(
    material_id: u32,
    name: String,
    values: Float32Array,
) -> Result<(), JsValue> {
    core::update_material_mat4(material_id, name, values)
}

#[wasm_bindgen]
pub fn update_material_bytes(
    material_id: u32,
    name: String,
    bytes: Uint8Array,
) -> Result<(), JsValue> {
    core::update_material_bytes(material_id, name, bytes)
}

#[wasm_bindgen]
pub fn update_material_texture_rgba8(
    material_id: u32,
    name: String,
    rgba: Uint8Array,
    width: u32,
    height: u32,
) -> Result<(), JsValue> {
    core::update_material_texture_rgba8(material_id, name, rgba, width, height)
}

#[wasm_bindgen]
pub fn update_material_texture_rgba16f(
    material_id: u32,
    name: String,
    data: Uint8Array,
    width: u32,
    height: u32,
) -> Result<(), JsValue> {
    core::update_material_texture_rgba16f(material_id, name, data, width, height)
}

#[wasm_bindgen]
pub fn update_material_light_data(material_id: u32, data: Uint8Array) -> Result<(), JsValue> {
    core::update_material_light_data(material_id, data)
}

#[wasm_bindgen]
pub fn update_material_light_count(material_id: u32, count: i32) -> Result<(), JsValue> {
    core::update_material_light_count(material_id, count)
}

#[wasm_bindgen]
pub fn update_material_env_matrix(material_id: u32, values: Float32Array) -> Result<(), JsValue> {
    core::update_material_env_matrix(material_id, values)
}

#[wasm_bindgen]
pub fn update_material_env_intensity(material_id: u32, value: f32) -> Result<(), JsValue> {
    core::update_material_env_intensity(material_id, value)
}

#[wasm_bindgen]
pub fn update_material_env_mips(material_id: u32, value: i32) -> Result<(), JsValue> {
    core::update_material_env_mips(material_id, value)
}

#[wasm_bindgen]
pub fn update_material_env_samples(material_id: u32, value: i32) -> Result<(), JsValue> {
    core::update_material_env_samples(material_id, value)
}

#[wasm_bindgen]
pub fn update_material_refraction_two_sided(material_id: u32, value: u32) -> Result<(), JsValue> {
    core::update_material_refraction_two_sided(material_id, value)
}

#[wasm_bindgen]
pub fn update_material_view_position(
    material_id: u32,
    x: f32,
    y: f32,
    z: f32,
) -> Result<(), JsValue> {
    core::update_material_view_position(material_id, x, y, z)
}

#[wasm_bindgen]
pub fn debug_dump_material(material_id: u32) -> js_sys::Promise {
    core::debug_dump_material(material_id)
}

#[wasm_bindgen]
pub fn set_edit_mode(active: bool) {
    core::set_edit_mode(active);
}

#[wasm_bindgen]
pub fn set_grid_visible(viewport_id: u32, visible: bool) -> Result<(), JsValue> {
    core::set_grid_visible(viewport_id, visible)
}

#[wasm_bindgen]
pub fn get_grid_visible(viewport_id: u32) -> bool {
    core::get_grid_visible(viewport_id)
}

#[wasm_bindgen]
pub async fn pick_object(viewport_id: u32, pixel_x: u32, pixel_y: u32) -> u32 {
    core::pick_object(viewport_id, pixel_x, pixel_y).await
}

#[wasm_bindgen]
pub fn queue_selection_pick(pixel_x: u32, pixel_y: u32, additive: bool) {
    core::queue_selection_pick(pixel_x, pixel_y, additive);
}

#[wasm_bindgen]
pub fn queue_box_select_pick(x0: u32, y0: u32, x1: u32, y1: u32, additive: bool) {
    core::queue_box_select_pick(x0, y0, x1, y1, additive);
}

#[wasm_bindgen]
pub fn get_overlay_selection(mesh_handle: u32) -> Uint32Array {
    core::get_overlay_selection(mesh_handle)
}

#[wasm_bindgen]
pub fn set_node_selection_data(node_id: u32, element_type: u8, indices: Uint32Array) {
    core::set_node_selection_data(node_id, element_type, indices);
}

#[wasm_bindgen]
pub fn get_node_selection_indices(node_id: u32) -> Uint32Array {
    core::get_node_selection_indices(node_id)
}

#[wasm_bindgen]
pub fn get_node_selection_element_type(node_id: u32) -> u32 {
    core::get_node_selection_element_type(node_id)
}

#[wasm_bindgen]
pub fn get_selection_node_ids() -> Uint32Array {
    core::get_selection_node_ids()
}

#[wasm_bindgen]
pub fn set_selected_handle(handle: u32) {
    core::set_selected_handle(handle);
}

#[wasm_bindgen]
pub fn set_outline_params(outline_px: f32, red: f32, green: f32, blue: f32, alpha: f32) {
    core::set_outline_params(outline_px, red, green, blue, alpha);
}

#[wasm_bindgen]
pub fn remove_overlay(object_handle: u32) {
    core::remove_overlay(object_handle);
}

#[wasm_bindgen]
pub fn set_overlay_mode(object_handle: u32, mode: u8) {
    core::set_overlay_mode(object_handle, mode);
}

#[wasm_bindgen]
pub fn get_overlay_mode(object_handle: u32) -> u8 {
    core::get_overlay_mode(object_handle)
}

#[wasm_bindgen]
pub fn compile_graph(graph_json: &str) -> Result<(), JsValue> {
    core::compile_graph(graph_json)
}

#[wasm_bindgen]
pub fn patch_node_value(node_id: u32, port: u32, value_json: &str) -> bool {
    core::patch_node_value(node_id, port, value_json)
}

#[wasm_bindgen]
pub fn run_tape(viewport_id: u32) -> Result<(), JsValue> {
    core::run_tape(viewport_id)
}

#[wasm_bindgen]
pub fn get_node_for_object(object_handle: u32) -> u32 {
    core::get_node_for_object(object_handle)
}

#[wasm_bindgen]
pub fn get_object_for_node(node_id: u32) -> u32 {
    core::get_object_for_node(node_id)
}

#[wasm_bindgen]
pub fn set_display_node(node_id: u32) {
    core::set_display_node(node_id);
}

#[wasm_bindgen]
pub fn get_display_node() -> u32 {
    core::get_display_node()
}

#[wasm_bindgen]
pub fn debug_set_enabled(v: bool) {
    core::debug_set_enabled(v);
}

#[wasm_bindgen]
pub fn debug_get_last_frame() -> String {
    core::debug_get_last_frame()
}

#[wasm_bindgen]
pub fn debug_get_all_frames() -> String {
    core::debug_get_all_frames()
}

#[wasm_bindgen]
pub fn debug_get_pending() -> String {
    core::debug_get_pending()
}

#[wasm_bindgen]
pub fn debug_flush() {
    core::debug_flush()
}

#[wasm_bindgen]
pub fn debug_clear() {
    core::debug_clear()
}

#[wasm_bindgen]
pub fn debug_draw_rect(x0: u32, y0: u32, x1: u32, y1: u32, r: f32, g: f32, b: f32, a: f32) {
    core::debug_draw_rect(x0, y0, x1, y1, r, g, b, a);
}

#[wasm_bindgen]
pub fn debug_draw_crosshair(px: u32, py: u32, size_px: u32, r: f32, g: f32, b: f32, a: f32) {
    core::debug_draw_crosshair(px, py, size_px, r, g, b, a)
}

#[wasm_bindgen]
pub fn debug_draw_clear() {
    core::debug_draw_clear()
}

#[wasm_bindgen]
pub fn debug_list_textures() -> String {
    core::debug_list_textures()
}

#[wasm_bindgen]
pub fn debug_capture_texture(name: String) -> js_sys::Promise {
    core::debug_capture_texture(name)
}

#[wasm_bindgen]
pub fn get_scene_outliner_revision() -> u64 {
    core::get_scene_outliner_revision()
}

#[wasm_bindgen]
pub fn get_scene_outliner_snapshot() -> String {
    core::get_scene_outliner_snapshot()
}
