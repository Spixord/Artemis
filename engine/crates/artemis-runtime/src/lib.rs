mod builtins;

use artemis_core::core::engine::ArtemisCore;
use artemis_core::core::error::ArtemisError;
use artemis_core::core::nodes::render::states::render::RenderState;
use artemis_core::core::runtime::frame::{GraphFrame, PickResult};
use artemis_core::core::runtime::renderer::command::PickTicket;
use js_sys::{Float32Array, Uint8Array, Uint32Array};
use wasm_bindgen::prelude::*;
use web_sys::{GpuCanvasContext, GpuDevice, GpuQueue, GpuTextureFormat};

#[wasm_bindgen]
pub struct ArtemisEngine {
    core: ArtemisCore,
}

#[wasm_bindgen]
pub struct ArtemisRenderer {
    render: RenderState,
    picks: Vec<PickTicket>,
    awaited: usize,
}

#[wasm_bindgen]
impl ArtemisEngine {
    pub fn init_engine() -> Result<ArtemisEngine, JsValue> {
        builtins::link();

        let core =
            artemis_core::initialize_engine().map_err(|e| JsValue::from_str(&e.to_string()))?;

        Ok(ArtemisEngine { core })
    }

    pub fn get_registry_schema(&self) -> String {
        artemis_core::core::api::schema::get_registry_schema(&self.core)
    }

    pub fn get_node_by_label(label: &str) -> String {
        artemis_core::core::api::schema::get_node_by_label(label)
    }

    pub fn get_shader_source(opcode: u32) -> String {
        artemis_core::core::api::schema::get_shader_source(opcode)
    }

    pub fn list_domain_names() -> String {
        artemis_core::core::api::schema::list_domain_names()
    }

    pub fn list_category_names(domain_name: &str) -> String {
        artemis_core::core::api::schema::list_category_names(domain_name)
    }

    pub fn list_node_names(category_name: &str) -> String {
        artemis_core::core::api::schema::list_node_names(category_name)
    }

    pub fn commit_picks(&mut self, batch: &[u8]) -> Result<u32, JsValue> {
        let results: Vec<PickResult> = decode(batch)?;
        let mut committed = 0;
        for result in results {
            if artemis_core::core::api::graph::commit_pick_result(&mut self.core, result) {
                committed += 1;
            }
        }
        Ok(committed)
    }

    pub fn queue_selection_pick(&mut self, pixel_x: u32, pixel_y: u32, additive: bool) {
        artemis_core::core::api::selection::queue_selection_pick(
            &mut self.core,
            pixel_x,
            pixel_y,
            additive,
        );
    }

    pub fn queue_box_select_pick(&mut self, x0: u32, y0: u32, x1: u32, y1: u32, additive: bool) {
        artemis_core::core::api::selection::queue_box_select_pick(
            &mut self.core,
            x0,
            y0,
            x1,
            y1,
            additive,
        );
    }

    pub fn set_node_selection_data(
        &mut self,
        node_id: u32,
        element_type: u8,
        indices: Uint32Array,
    ) {
        artemis_core::core::api::selection::set_node_selection_data(
            &mut self.core,
            node_id,
            element_type,
            indices,
        );
    }

    pub fn get_node_selection_indices(&self, node_id: u32) -> Uint32Array {
        artemis_core::core::api::selection::get_node_selection_indices(&self.core, node_id)
    }

    pub fn get_node_selection_element_type(&self, node_id: u32) -> u32 {
        artemis_core::core::api::selection::get_node_selection_element_type(&self.core, node_id)
    }

    pub fn get_selection_node_ids(&self) -> Uint32Array {
        artemis_core::core::api::selection::get_selection_node_ids(&self.core)
    }

    pub fn get_node_object_bounds(&self, node_id: u32) -> Option<Float32Array> {
        artemis_core::core::api::selection::get_node_object_bounds(&self.core, node_id)
    }

    pub fn compile_graph(&mut self, graph_json: &str) -> Result<(), JsValue> {
        to_js_result(artemis_core::core::api::graph::compile_graph(
            &mut self.core,
            graph_json,
        ))
    }

    pub fn patch_node_value(&mut self, node_id: u32, port: u32, value_json: &str) -> bool {
        artemis_core::core::api::graph::patch_node_value(&mut self.core, node_id, port, value_json)
    }

    pub fn run_tape(&mut self) -> Result<Vec<u8>, JsValue> {
        let frame = artemis_core::core::api::graph::run_tape(&mut self.core)
            .map_err(|e| to_js_error(&e))?;
        encode(&frame)
    }

    pub fn take_frame(&mut self) -> Result<Vec<u8>, JsValue> {
        encode(&artemis_core::core::api::graph::take_graph_frame(
            &mut self.core,
            Vec::new(),
        ))
    }

    pub fn get_node_for_object(&self, object_handle: u32) -> u32 {
        artemis_core::core::api::scene::get_node_for_object(&self.core, object_handle)
    }

    pub fn get_object_for_node(&self, node_id: u32) -> u32 {
        artemis_core::core::api::scene::get_object_for_node(&self.core, node_id)
    }

    pub fn set_display_node(&mut self, node_id: u32) {
        artemis_core::core::api::scene::set_display_node(&mut self.core, node_id);
    }

    pub fn get_display_node(&self) -> u32 {
        artemis_core::core::api::scene::get_display_node(&self.core)
    }

    pub fn get_scene_outliner_revision(&self) -> u64 {
        artemis_core::core::api::scene::get_scene_outliner_revision(&self.core)
    }

    pub fn get_scene_outliner_snapshot(&self) -> String {
        artemis_core::core::api::scene::get_scene_outliner_snapshot(&self.core)
    }

    pub fn export_scene_for_host(&self) -> Vec<u8> {
        artemis_core::core::api::scene::export_scene_for_host(&self.core)
    }

    pub fn plugin_command(
        &mut self,
        plugin_id: &str,
        command: &str,
        payload_json: &str,
    ) -> Result<String, JsValue> {
        let bytes = artemis_core::core::api::plugin::plugin_command(
            &mut self.core,
            plugin_id,
            command,
            payload_json.as_bytes(),
        )
        .map_err(|error| JsValue::from_str(&error.to_string()))?;

        String::from_utf8(bytes).map_err(|error| JsValue::from_str(&error.to_string()))
    }

    pub fn plugin_command_bytes(
        &mut self,
        plugin_id: &str,
        command: &str,
        payload: &[u8],
    ) -> Result<Vec<u8>, JsValue> {
        artemis_core::core::api::plugin::plugin_command(&mut self.core, plugin_id, command, payload)
            .map_err(|error| JsValue::from_str(&error.to_string()))
    }

    pub fn debug_set_enabled(&mut self, v: bool) {
        artemis_core::core::api::debug::debug_set_enabled(&mut self.core, v);
    }

    pub fn debug_get_last_frame(&mut self) -> String {
        artemis_core::core::api::debug::debug_get_last_frame(&self.core)
    }

    pub fn debug_get_all_frames(&self) -> String {
        artemis_core::core::api::debug::debug_get_all_frames(&self.core)
    }

    pub fn debug_get_pending(&self) -> String {
        artemis_core::core::api::debug::debug_get_pending(&self.core)
    }

    pub fn debug_flush(&mut self) {
        artemis_core::core::api::debug::debug_flush(&mut self.core)
    }

    pub fn debug_clear(&mut self) {
        artemis_core::core::api::debug::debug_clear(&mut self.core)
    }
}

#[wasm_bindgen]
impl ArtemisRenderer {
    pub fn init_renderer(device: GpuDevice, queue: GpuQueue) -> Result<ArtemisRenderer, JsValue> {
        let render = artemis_core::initialize_renderer(device, queue)
            .map_err(|e| JsValue::from_str(&e.to_string()))?;

        Ok(ArtemisRenderer {
            render,
            picks: Vec::new(),
            awaited: 0,
        })
    }

    pub fn set_canvas_context(
        &mut self,
        viewport_id: u32,
        ctx: GpuCanvasContext,
        format: GpuTextureFormat,
        width: u32,
        height: u32,
    ) -> Result<(), JsValue> {
        to_js_result(artemis_core::core::api::viewport::set_canvas_context(
            &mut self.render,
            viewport_id,
            ctx,
            format,
            width,
            height,
        ))
    }

    pub fn on_canvas_resize(
        &mut self,
        viewport_id: u32,
        width: u32,
        height: u32,
    ) -> Result<(), JsValue> {
        to_js_result(artemis_core::core::api::viewport::on_canvas_resize(
            &mut self.render,
            viewport_id,
            width,
            height,
        ))
    }

    pub fn upload_matcap(
        &mut self,
        rgba: &Uint8Array,
        width: u32,
        height: u32,
    ) -> Result<(), JsValue> {
        to_js_result(artemis_core::core::api::rendering::upload_matcap(
            &mut self.render,
            rgba,
            width,
            height,
        ))
    }

    pub fn upload_material_shader(
        &mut self,
        material_id: u32,
        fragment_wgsl: String,
        manifest_json: String,
    ) -> Result<(), JsValue> {
        to_js_result(artemis_core::core::api::materials::upload_material_shader(
            &mut self.render,
            material_id,
            fragment_wgsl,
            manifest_json,
        ))
    }

    pub fn update_material_f32(
        &mut self,
        material_id: u32,
        name: String,
        value: f32,
    ) -> Result<(), JsValue> {
        to_js_result(artemis_core::core::api::materials::update_material_f32(
            &mut self.render,
            material_id,
            name,
            value,
        ))
    }

    pub fn update_material_i32(
        &mut self,
        material_id: u32,
        name: String,
        value: i32,
    ) -> Result<(), JsValue> {
        to_js_result(artemis_core::core::api::materials::update_material_i32(
            &mut self.render,
            material_id,
            name,
            value,
        ))
    }

    pub fn update_material_u32(
        &mut self,
        material_id: u32,
        name: String,
        value: u32,
    ) -> Result<(), JsValue> {
        to_js_result(artemis_core::core::api::materials::update_material_u32(
            &mut self.render,
            material_id,
            name,
            value,
        ))
    }

    pub fn update_material_vec3(
        &mut self,
        material_id: u32,
        name: String,
        x: f32,
        y: f32,
        z: f32,
    ) -> Result<(), JsValue> {
        to_js_result(artemis_core::core::api::materials::update_material_vec3(
            &mut self.render,
            material_id,
            name,
            x,
            y,
            z,
        ))
    }

    pub fn update_material_mat4(
        &mut self,
        material_id: u32,
        name: String,
        values: Float32Array,
    ) -> Result<(), JsValue> {
        to_js_result(artemis_core::core::api::materials::update_material_mat4(
            &mut self.render,
            material_id,
            name,
            values,
        ))
    }

    pub fn update_material_bytes(
        &mut self,
        material_id: u32,
        name: String,
        bytes: Uint8Array,
    ) -> Result<(), JsValue> {
        to_js_result(artemis_core::core::api::materials::update_material_bytes(
            &mut self.render,
            material_id,
            name,
            bytes,
        ))
    }

    pub fn update_material_texture_rgba8(
        &mut self,
        material_id: u32,
        name: String,
        rgba: Uint8Array,
        width: u32,
        height: u32,
    ) -> Result<(), JsValue> {
        to_js_result(
            artemis_core::core::api::materials::update_material_texture_rgba8(
                &mut self.render,
                material_id,
                name,
                rgba,
                width,
                height,
            ),
        )
    }

    pub fn update_material_texture_rgba16f(
        &mut self,
        material_id: u32,
        name: String,
        data: Uint8Array,
        width: u32,
        height: u32,
    ) -> Result<(), JsValue> {
        to_js_result(
            artemis_core::core::api::materials::update_material_texture_rgba16f(
                &mut self.render,
                material_id,
                name,
                data,
                width,
                height,
            ),
        )
    }

    pub fn update_material_light_data(
        &mut self,
        material_id: u32,
        data: Uint8Array,
    ) -> Result<(), JsValue> {
        to_js_result(
            artemis_core::core::api::materials::update_material_light_data(
                &mut self.render,
                material_id,
                data,
            ),
        )
    }

    pub fn update_material_light_count(
        &mut self,
        material_id: u32,
        count: i32,
    ) -> Result<(), JsValue> {
        to_js_result(
            artemis_core::core::api::materials::update_material_light_count(
                &mut self.render,
                material_id,
                count,
            ),
        )
    }

    pub fn update_material_env_matrix(
        &mut self,
        material_id: u32,
        values: Float32Array,
    ) -> Result<(), JsValue> {
        to_js_result(
            artemis_core::core::api::materials::update_material_env_matrix(
                &mut self.render,
                material_id,
                values,
            ),
        )
    }

    pub fn update_material_env_intensity(
        &mut self,
        material_id: u32,
        value: f32,
    ) -> Result<(), JsValue> {
        to_js_result(
            artemis_core::core::api::materials::update_material_env_intensity(
                &mut self.render,
                material_id,
                value,
            ),
        )
    }

    pub fn update_material_env_mips(
        &mut self,
        material_id: u32,
        value: i32,
    ) -> Result<(), JsValue> {
        to_js_result(
            artemis_core::core::api::materials::update_material_env_mips(
                &mut self.render,
                material_id,
                value,
            ),
        )
    }

    pub fn update_material_env_samples(
        &mut self,
        material_id: u32,
        value: i32,
    ) -> Result<(), JsValue> {
        to_js_result(
            artemis_core::core::api::materials::update_material_env_samples(
                &mut self.render,
                material_id,
                value,
            ),
        )
    }

    pub fn update_material_refraction_two_sided(
        &mut self,
        material_id: u32,
        value: u32,
    ) -> Result<(), JsValue> {
        to_js_result(
            artemis_core::core::api::materials::update_material_refraction_two_sided(
                &mut self.render,
                material_id,
                value,
            ),
        )
    }

    pub fn update_material_view_position(
        &mut self,
        material_id: u32,
        x: f32,
        y: f32,
        z: f32,
    ) -> Result<(), JsValue> {
        to_js_result(
            artemis_core::core::api::materials::update_material_view_position(
                &mut self.render,
                material_id,
                x,
                y,
                z,
            ),
        )
    }

    pub fn debug_dump_material(&self, material_id: u32) -> Result<js_sys::Promise, JsValue> {
        let future =
            artemis_core::core::api::materials::debug_dump_material(&self.render, material_id)
                .map_err(|error| to_js_error(&error))?;

        Ok(wasm_bindgen_futures::future_to_promise(async move {
            future
                .await
                .map(|_| JsValue::UNDEFINED)
                .map_err(|error| to_js_error(&error))
        }))
    }

    pub fn set_edit_mode(&mut self, active: bool) {
        artemis_core::core::api::rendering::set_edit_mode(&mut self.render, active);
    }

    pub fn set_shading_mode(&mut self, mode: &str) -> Result<(), JsValue> {
        to_js_result(artemis_core::core::api::rendering::set_shading_mode(
            &mut self.render,
            mode,
        ))
    }

    pub fn begin_object_pick(
        &mut self,
        viewport_id: u32,
        pixel_x: u32,
        pixel_y: u32,
    ) -> Result<JsValue, JsValue> {
        to_js_result(artemis_core::core::api::selection::begin_object_pick(
            &mut self.render,
            viewport_id,
            pixel_x,
            pixel_y,
        ))
        .map(JsValue::from)
    }

    pub fn finish_object_pick(&mut self, viewport_id: u32) -> u32 {
        artemis_core::core::api::selection::finish_object_pick(&mut self.render, viewport_id)
    }

    pub fn set_selected_handle(&mut self, handle: u32) {
        artemis_core::core::api::selection::set_selected_handle(&mut self.render, handle);
    }

    pub fn set_outline_params(
        &mut self,
        outline_px: f32,
        red: f32,
        green: f32,
        blue: f32,
        alpha: f32,
    ) {
        artemis_core::core::api::selection::set_outline_params(
            &mut self.render,
            outline_px,
            red,
            green,
            blue,
            alpha,
        );
    }

    pub fn get_overlay_selection(&self, mesh_handle: u32) -> Uint32Array {
        artemis_core::core::api::selection::get_overlay_selection(&self.render, mesh_handle)
    }

    pub fn remove_overlay(&mut self, object_handle: u32) {
        artemis_core::core::api::selection::remove_overlay(&mut self.render, object_handle);
    }

    pub fn set_overlay_mode(&mut self, object_handle: u32, mode: u8) {
        artemis_core::core::api::selection::set_overlay_mode(&mut self.render, object_handle, mode);
    }

    pub fn get_overlay_mode(&mut self, object_handle: u32) -> u8 {
        artemis_core::core::api::selection::get_overlay_mode(&mut self.render, object_handle)
    }

    pub fn set_grid_visible(&mut self, viewport_id: u32, visible: bool) -> Result<(), JsValue> {
        to_js_result(artemis_core::core::api::viewport::set_grid_visible(
            &mut self.render,
            viewport_id,
            visible,
        ))
    }

    pub fn get_grid_visible(&self, viewport_id: u32) -> bool {
        artemis_core::core::api::viewport::get_grid_visible(&self.render, viewport_id)
    }

    #[wasm_bindgen]
    pub fn set_grid_scale(&mut self, viewport_id: u32, scale: f32) -> Result<(), JsValue> {
        to_js_result(artemis_core::core::api::viewport::set_grid_scale(
            &mut self.render,
            viewport_id,
            scale,
        ))
    }

    pub fn apply_graph_frame(&mut self, viewport_id: u32, frame: &[u8]) -> Result<(), JsValue> {
        let frame: GraphFrame = decode(frame)?;
        let tickets = artemis_core::core::runtime::renderer::command::apply_graph_frame(
            &mut self.render,
            viewport_id,
            frame,
        )
        .map_err(|e| to_js_error(&e))?;

        self.picks.extend(tickets);
        Ok(())
    }

    pub fn pending_pick_promises(&mut self) -> js_sys::Array {
        self.awaited = self.picks.len();
        self.picks.iter().map(|t| t.promise.clone()).collect()
    }

    pub fn finish_picks(&mut self) -> Result<Vec<u8>, JsValue> {
        let done: Vec<_> = self.picks.drain(..self.awaited).collect();
        self.awaited = 0;

        let results: Vec<PickResult> = done
            .into_iter()
            .map(|t| {
                artemis_core::core::runtime::renderer::command::finish_pick(&mut self.render, t)
            })
            .collect();
        encode(&results)
    }

    pub fn drop_picks(&mut self) {
        let _ = self.picks.drain(..self.awaited);
        self.awaited = 0;
    }

    pub fn render_frame(
        &mut self,
        viewport_id: u32,
        proj: &Float32Array,
        view: &Float32Array,
    ) -> Result<(), JsValue> {
        to_js_result(artemis_core::core::api::rendering::render_frame(
            &mut self.render,
            viewport_id,
            proj,
            view,
        ))
    }

    pub fn debug_draw_rect(
        &mut self,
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
            &mut self.render,
            x0,
            y0,
            x1,
            y1,
            r,
            g,
            b,
            a,
        ))
    }

    pub fn debug_draw_crosshair(
        &mut self,
        px: u32,
        py: u32,
        size_px: u32,
        r: f32,
        g: f32,
        b: f32,
        a: f32,
    ) -> Result<(), JsValue> {
        to_js_result(artemis_core::core::api::debug::debug_draw_crosshair(
            &mut self.render,
            px,
            py,
            size_px,
            r,
            g,
            b,
            a,
        ))
    }

    pub fn debug_draw_clear(&mut self) -> Result<(), JsValue> {
        to_js_result(artemis_core::core::api::debug::debug_draw_clear(
            &mut self.render,
        ))
    }

    pub fn debug_list_textures(&self) -> Result<String, JsValue> {
        to_js_result(artemis_core::core::api::debug::debug_list_textures(
            &self.render,
        ))
    }

    pub fn debug_capture_texture(&self, name: String) -> Result<js_sys::Promise, JsValue> {
        let future = artemis_core::core::api::debug::debug_capture_texture(&self.render, &name)
            .map_err(|error| to_js_error(&error))?;

        Ok(wasm_bindgen_futures::future_to_promise(async move {
            future
                .await
                .map(|bytes| Uint8Array::from(bytes.as_slice()).into())
                .map_err(|error| to_js_error(&error))
        }))
    }
}

fn encode<T: serde::Serialize>(value: &T) -> Result<Vec<u8>, JsValue> {
    postcard::to_allocvec(value).map_err(|e| JsValue::from_str(&e.to_string()))
}

fn decode<T: serde::de::DeserializeOwned>(bytes: &[u8]) -> Result<T, JsValue> {
    postcard::from_bytes(bytes).map_err(|e| JsValue::from_str(&e.to_string()))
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
