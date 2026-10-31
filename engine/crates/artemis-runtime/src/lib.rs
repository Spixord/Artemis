mod builtins;

use js_sys::{Float32Array, Uint8Array, Uint32Array};
use wasm_bindgen::prelude::*;
use web_sys::{GpuBuffer, GpuCanvasContext, GpuDevice, GpuQueue, GpuTextureFormat};

use artemis_core::core::error::ArtemisError;

#[wasm_bindgen]
pub async fn init_engine(device: GpuDevice, queue: GpuQueue) -> Result<(), JsValue> {
    builtins::link();

    artemis_core::init_engine(device, queue)
        .await
        .map_err(|error| to_js_error(&error))
}

#[wasm_bindgen]
pub fn get_registry_schema() -> String {
    artemis_core::core::api::schema::get_registry_schema()
}

#[wasm_bindgen]
pub fn get_node_by_label(label: &str) -> String {
    artemis_core::core::api::schema::get_node_by_label(label)
}

#[wasm_bindgen]
pub fn get_shader_source(opcode: u32) -> String {
    artemis_core::core::api::schema::get_shader_source(opcode)
}

#[wasm_bindgen]
pub fn list_domain_names() -> String {
    artemis_core::core::api::schema::list_domain_names()
}

#[wasm_bindgen]
pub fn list_category_names(domain_name: &str) -> String {
    artemis_core::core::api::schema::list_category_names(domain_name)
}

#[wasm_bindgen]
pub fn list_node_names(category_name: &str) -> String {
    artemis_core::core::api::schema::list_node_names(category_name)
}

#[wasm_bindgen]
pub fn set_canvas_context(
    viewport_id: u32,
    ctx: GpuCanvasContext,
    format: GpuTextureFormat,
    width: u32,
    height: u32,
) -> Result<(), JsValue> {
    to_js_result(artemis_core::core::api::viewport::set_canvas_context(
        viewport_id,
        ctx,
        format,
        width,
        height,
    ))
}

#[wasm_bindgen]
pub fn on_canvas_resize(viewport_id: u32, width: u32, height: u32) -> Result<(), JsValue> {
    to_js_result(artemis_core::core::api::viewport::on_canvas_resize(
        viewport_id,
        width,
        height,
    ))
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
    artemis_core::core::api::rendering::set_mesh_buffers(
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
    to_js_result(artemis_core::core::api::rendering::upload_matcap(
        rgba, width, height,
    ))
}

#[wasm_bindgen]
pub fn render_frame(
    viewport_id: u32,
    proj: &Float32Array,
    view: &Float32Array,
) -> Result<(), JsValue> {
    to_js_result(artemis_core::core::api::rendering::render_frame(
        viewport_id,
        proj,
        view,
    ))
}

#[wasm_bindgen]
pub fn set_shading_mode(mode: &str) -> Result<(), JsValue> {
    to_js_result(artemis_core::core::api::rendering::set_shading_mode(mode))
}

#[wasm_bindgen]
pub fn upload_material_shader(
    material_id: u32,
    fragment_wgsl: String,
    manifest_json: String,
) -> Result<(), JsValue> {
    to_js_result(artemis_core::core::api::materials::upload_material_shader(
        material_id,
        fragment_wgsl,
        manifest_json,
    ))
}

#[wasm_bindgen]
pub fn update_material_f32(material_id: u32, name: String, value: f32) -> Result<(), JsValue> {
    to_js_result(artemis_core::core::api::materials::update_material_f32(
        material_id,
        name,
        value,
    ))
}

#[wasm_bindgen]
pub fn update_material_i32(material_id: u32, name: String, value: i32) -> Result<(), JsValue> {
    to_js_result(artemis_core::core::api::materials::update_material_i32(
        material_id,
        name,
        value,
    ))
}

#[wasm_bindgen]
pub fn update_material_u32(material_id: u32, name: String, value: u32) -> Result<(), JsValue> {
    to_js_result(artemis_core::core::api::materials::update_material_u32(
        material_id,
        name,
        value,
    ))
}

#[wasm_bindgen]
pub fn update_material_vec3(
    material_id: u32,
    name: String,
    x: f32,
    y: f32,
    z: f32,
) -> Result<(), JsValue> {
    to_js_result(artemis_core::core::api::materials::update_material_vec3(
        material_id,
        name,
        x,
        y,
        z,
    ))
}

#[wasm_bindgen]
pub fn update_material_mat4(
    material_id: u32,
    name: String,
    values: Float32Array,
) -> Result<(), JsValue> {
    to_js_result(artemis_core::core::api::materials::update_material_mat4(
        material_id,
        name,
        values,
    ))
}

#[wasm_bindgen]
pub fn update_material_bytes(
    material_id: u32,
    name: String,
    bytes: Uint8Array,
) -> Result<(), JsValue> {
    to_js_result(artemis_core::core::api::materials::update_material_bytes(
        material_id,
        name,
        bytes,
    ))
}

#[wasm_bindgen]
pub fn update_material_texture_rgba8(
    material_id: u32,
    name: String,
    rgba: Uint8Array,
    width: u32,
    height: u32,
) -> Result<(), JsValue> {
    to_js_result(
        artemis_core::core::api::materials::update_material_texture_rgba8(
            material_id,
            name,
            rgba,
            width,
            height,
        ),
    )
}

#[wasm_bindgen]
pub fn update_material_texture_rgba16f(
    material_id: u32,
    name: String,
    data: Uint8Array,
    width: u32,
    height: u32,
) -> Result<(), JsValue> {
    to_js_result(
        artemis_core::core::api::materials::update_material_texture_rgba16f(
            material_id,
            name,
            data,
            width,
            height,
        ),
    )
}

#[wasm_bindgen]
pub fn update_material_light_data(material_id: u32, data: Uint8Array) -> Result<(), JsValue> {
    to_js_result(artemis_core::core::api::materials::update_material_light_data(material_id, data))
}

#[wasm_bindgen]
pub fn update_material_light_count(material_id: u32, count: i32) -> Result<(), JsValue> {
    to_js_result(
        artemis_core::core::api::materials::update_material_light_count(material_id, count),
    )
}

#[wasm_bindgen]
pub fn update_material_env_matrix(material_id: u32, values: Float32Array) -> Result<(), JsValue> {
    to_js_result(
        artemis_core::core::api::materials::update_material_env_matrix(material_id, values),
    )
}

#[wasm_bindgen]
pub fn update_material_env_intensity(material_id: u32, value: f32) -> Result<(), JsValue> {
    to_js_result(
        artemis_core::core::api::materials::update_material_env_intensity(material_id, value),
    )
}

#[wasm_bindgen]
pub fn update_material_env_mips(material_id: u32, value: i32) -> Result<(), JsValue> {
    to_js_result(artemis_core::core::api::materials::update_material_env_mips(material_id, value))
}

#[wasm_bindgen]
pub fn update_material_env_samples(material_id: u32, value: i32) -> Result<(), JsValue> {
    to_js_result(
        artemis_core::core::api::materials::update_material_env_samples(material_id, value),
    )
}

#[wasm_bindgen]
pub fn update_material_refraction_two_sided(material_id: u32, value: u32) -> Result<(), JsValue> {
    to_js_result(
        artemis_core::core::api::materials::update_material_refraction_two_sided(
            material_id,
            value,
        ),
    )
}

#[wasm_bindgen]
pub fn update_material_view_position(
    material_id: u32,
    x: f32,
    y: f32,
    z: f32,
) -> Result<(), JsValue> {
    to_js_result(
        artemis_core::core::api::materials::update_material_view_position(material_id, x, y, z),
    )
}

#[wasm_bindgen]
pub async fn debug_dump_material(material_id: u32) -> Result<(), JsValue> {
    artemis_core::core::api::materials::debug_dump_material(material_id)
        .await
        .map_err(|error| to_js_error(&error))
}

#[wasm_bindgen]
pub fn set_edit_mode(active: bool) {
    artemis_core::core::api::rendering::set_edit_mode(active);
}

#[wasm_bindgen]
pub fn set_grid_visible(viewport_id: u32, visible: bool) -> Result<(), JsValue> {
    to_js_result(artemis_core::core::api::viewport::set_grid_visible(
        viewport_id,
        visible,
    ))
}

#[wasm_bindgen]
pub fn get_grid_visible(viewport_id: u32) -> bool {
    artemis_core::core::api::viewport::get_grid_visible(viewport_id)
}

#[wasm_bindgen]
pub async fn pick_object(viewport_id: u32, pixel_x: u32, pixel_y: u32) -> u32 {
    artemis_core::core::api::selection::pick_object(viewport_id, pixel_x, pixel_y).await
}

#[wasm_bindgen]
pub fn queue_selection_pick(pixel_x: u32, pixel_y: u32, additive: bool) {
    artemis_core::core::api::selection::queue_selection_pick(pixel_x, pixel_y, additive);
}

#[wasm_bindgen]
pub fn queue_box_select_pick(x0: u32, y0: u32, x1: u32, y1: u32, additive: bool) {
    artemis_core::core::api::selection::queue_box_select_pick(x0, y0, x1, y1, additive);
}

#[wasm_bindgen]
pub fn get_overlay_selection(mesh_handle: u32) -> Uint32Array {
    artemis_core::core::api::selection::get_overlay_selection(mesh_handle)
}

#[wasm_bindgen]
pub fn set_node_selection_data(node_id: u32, element_type: u8, indices: Uint32Array) {
    artemis_core::core::api::selection::set_node_selection_data(node_id, element_type, indices);
}

#[wasm_bindgen]
pub fn get_node_selection_indices(node_id: u32) -> Uint32Array {
    artemis_core::core::api::selection::get_node_selection_indices(node_id)
}

#[wasm_bindgen]
pub fn get_node_selection_element_type(node_id: u32) -> u32 {
    artemis_core::core::api::selection::get_node_selection_element_type(node_id)
}

#[wasm_bindgen]
pub fn get_selection_node_ids() -> Uint32Array {
    artemis_core::core::api::selection::get_selection_node_ids()
}

#[wasm_bindgen]
pub fn set_selected_handle(handle: u32) {
    artemis_core::core::api::selection::set_selected_handle(handle);
}

#[wasm_bindgen]
pub fn set_outline_params(outline_px: f32, red: f32, green: f32, blue: f32, alpha: f32) {
    artemis_core::core::api::selection::set_outline_params(outline_px, red, green, blue, alpha);
}

#[wasm_bindgen]
pub fn remove_overlay(object_handle: u32) {
    artemis_core::core::api::selection::remove_overlay(object_handle);
}

#[wasm_bindgen]
pub fn set_overlay_mode(object_handle: u32, mode: u8) {
    artemis_core::core::api::selection::set_overlay_mode(object_handle, mode);
}

#[wasm_bindgen]
pub fn get_overlay_mode(object_handle: u32) -> u8 {
    artemis_core::core::api::selection::get_overlay_mode(object_handle)
}

#[wasm_bindgen]
pub fn compile_graph(graph_json: &str) -> Result<(), JsValue> {
    to_js_result(artemis_core::core::api::graph::compile_graph(graph_json))
}

#[wasm_bindgen]
pub fn patch_node_value(node_id: u32, port: u32, value_json: &str) -> bool {
    artemis_core::core::api::graph::patch_node_value(node_id, port, value_json)
}

#[wasm_bindgen]
pub fn run_tape(viewport_id: u32) -> Result<(), JsValue> {
    to_js_result(artemis_core::core::api::graph::run_tape(viewport_id))
}

#[wasm_bindgen]
pub fn plugin_command(
    plugin_id: &str,
    command: &str,
    payload_json: &str,
) -> Result<String, JsValue> {
    let bytes = artemis_core::core::api::plugin::plugin_command(
        plugin_id,
        command,
        payload_json.as_bytes(),
    )
    .map_err(|error| JsValue::from_str(&error.to_string()))?;

    String::from_utf8(bytes).map_err(|error| JsValue::from_str(&error.to_string()))
}

#[wasm_bindgen]
pub fn get_node_for_object(object_handle: u32) -> u32 {
    artemis_core::core::api::scene::get_node_for_object(object_handle)
}

#[wasm_bindgen]
pub fn get_object_for_node(node_id: u32) -> u32 {
    artemis_core::core::api::scene::get_object_for_node(node_id)
}

#[wasm_bindgen]
pub fn set_display_node(node_id: u32) {
    artemis_core::core::api::scene::set_display_node(node_id);
}

#[wasm_bindgen]
pub fn get_display_node() -> u32 {
    artemis_core::core::api::scene::get_display_node()
}

#[wasm_bindgen]
pub fn debug_set_enabled(v: bool) {
    artemis_core::core::api::debug::debug_set_enabled(v);
}

#[wasm_bindgen]
pub fn debug_get_last_frame() -> String {
    artemis_core::core::api::debug::debug_get_last_frame()
}

#[wasm_bindgen]
pub fn debug_get_all_frames() -> String {
    artemis_core::core::api::debug::debug_get_all_frames()
}

#[wasm_bindgen]
pub fn debug_get_pending() -> String {
    artemis_core::core::api::debug::debug_get_pending()
}

#[wasm_bindgen]
pub fn debug_flush() {
    artemis_core::core::api::debug::debug_flush()
}

#[wasm_bindgen]
pub fn debug_clear() {
    artemis_core::core::api::debug::debug_clear()
}

#[wasm_bindgen]
pub fn debug_draw_rect(
    x0: u32,
    y0: u32,
    x1: u32,
    y1: u32,
    r: f32,
    g: f32,
    b: f32,
    a: f32,
) -> Result<(), JsValue> {
    to_js_result(artemis_core::core::api::debug::debug_draw_rect(
        x0, y0, x1, y1, r, g, b, a,
    ))
}

#[wasm_bindgen]
pub fn debug_draw_crosshair(
    px: u32,
    py: u32,
    size_px: u32,
    r: f32,
    g: f32,
    b: f32,
    a: f32,
) -> Result<(), JsValue> {
    to_js_result(artemis_core::core::api::debug::debug_draw_crosshair(
        px, py, size_px, r, g, b, a,
    ))
}

#[wasm_bindgen]
pub fn debug_draw_clear() -> Result<(), JsValue> {
    to_js_result(artemis_core::core::api::debug::debug_draw_clear())
}

#[wasm_bindgen]
pub fn debug_list_textures() -> Result<String, JsValue> {
    to_js_result(artemis_core::core::api::debug::debug_list_textures())
}

#[wasm_bindgen]
pub async fn debug_capture_texture(name: String) -> Result<Vec<u8>, JsValue> {
    artemis_core::core::api::debug::debug_capture_texture(name)
        .await
        .map_err(|error| to_js_error(&error))
}

#[wasm_bindgen]
pub fn get_scene_outliner_revision() -> u64 {
    artemis_core::core::api::scene::get_scene_outliner_revision()
}

#[wasm_bindgen]
pub fn get_scene_outliner_snapshot() -> String {
    artemis_core::core::api::scene::get_scene_outliner_snapshot()
}

fn to_js_error(error: &ArtemisError) -> JsValue {
    #[cfg(debug_assertions)]
    {
        web_sys::console::error_1(
            &format!("Artemis {}: {:?}", error.code().as_str(), error,).into(),
        );
    }

    serde_wasm_bindgen::to_value(&error.report())
        .unwrap_or_else(|_| JsValue::from_str(error.code().as_str()))
}

fn to_js_result<T>(result: Result<T, ArtemisError>) -> Result<T, JsValue> {
    result.map_err(|error| to_js_error(&error))
}
