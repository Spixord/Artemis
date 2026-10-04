mod core;

use self::core::nodes::gpu::context::backend::GpuContext;
use crate::core::debugging::overlay2d::DebugColor;
use crate::core::debugging::recorder::DebugRecorder;
use crate::core::plugin::event_bus::NO_OP_BUS;
use crate::core::plugin::registry::PluginRegistry;
use crate::core::registry::{CORE_REGISTRY, OP_REGISTRY};
use crate::core::runtime::graph::types::{Compiler, Graph};
use crate::core::runtime::types::{
    ExecutionContext, ExecutionState, PendingBoxPick, PendingSelectionPick,
};
use crate::core::schema::RegistrySchema;
use crate::core::shading::shading::ShadingMode;
use artemis_plugin_api::{MeshHandle, ObjectHandle};
use artemis_plugin_api::{NodeHandle, PortDataType};
use js_sys::{Float32Array, Promise, Uint8Array, Uint32Array};
use serde_json::Value;
use std::cell::RefCell;
use wasm_bindgen::prelude::*;
use wasm_bindgen_futures::{JsFuture, future_to_promise};
use web_sys::{
    GpuBindGroup, GpuBindGroupLayout, GpuBuffer, GpuCanvasContext, GpuDevice, GpuQueue,
    GpuTextureFormat,
};

thread_local! {
    static GPU_CONTEXT: RefCell<Option<GpuContext>> = RefCell::new(None);
    static EXECUTION_STATE: RefCell<ExecutionState> = RefCell::new(ExecutionState::default());
    static PLUGIN_REGISTRY: RefCell<Option<PluginRegistry>> = RefCell::new(None);
    static DEBUG: RefCell<DebugRecorder> =
        RefCell::default();
}

pub(crate) fn with_gpu_context<R>(f: impl FnOnce(&mut GpuContext) -> R) -> Option<R> {
    GPU_CONTEXT.with(|ctx| ctx.borrow_mut().as_mut().map(f))
}

pub async fn init_engine(device: GpuDevice, queue: GpuQueue) {
    console_error_panic_hook::set_once();

    let _ = &*CORE_REGISTRY;
    let _ = &*OP_REGISTRY;

    match PluginRegistry::initialize(&NO_OP_BUS) {
        Ok(registry) => {
            PLUGIN_REGISTRY.with(|r| {
                *r.borrow_mut() = Some(registry);
            });
        }
        Err(e) => {
            web_sys::console::error_1(&JsValue::from_str(&format!(
                "Plugin registry init failed: {:?}",
                e
            )));
            // don't proceed — opcode map is broken if this fails
            return;
        }
    }

    match GpuContext::new(device, queue) {
        Ok(gpu) => {
            GPU_CONTEXT.with(|ctx| {
                *ctx.borrow_mut() = Some(gpu);
            });
        }
        Err(e) => {
            web_sys::console::error_1(&JsValue::from_str(&format!(
                "Failed to initialize GPU context: {:?}",
                e
            )));
        }
    }
}

pub fn get_registry_schema() -> String {
    let mut domains = CORE_REGISTRY.to_schema();

    PLUGIN_REGISTRY.with(|r| {
        if let Some(reg) = r.borrow().as_ref() {
            reg.inject_into_schema(&mut domains);
        }
    });

    domains.sort_by_key(|d| d.domain.id.0);

    let schema = RegistrySchema { domains };

    serde_json::to_string(&schema).unwrap_or_else(|e| format!(r#"{{"error":"{}"}}"#, e))
}

pub fn get_node_by_label(label: &str) -> String {
    let reg = &*CORE_REGISTRY;

    if let Some(&node_id) = reg.node_labels.get(label) {
        if let Some(node) = reg.get_node(node_id) {
            return serde_json::to_string(node)
                .unwrap_or_else(|e| format!(r#"{{"error": "{}"}}"#, e));
        }
    }

    format!(r#"{{"error": "Node '{}' not found"}}"#, label)
}

pub fn get_shader_source(opcode: u32) -> String {
    use crate::core::nodes::types::OpCode;

    let reg = &*CORE_REGISTRY;

    if let Ok(op) = OpCode::try_from(opcode) {
        if let Some(shader) = reg.get_shader(op) {
            return shader.source.to_string();
        }
    }

    String::new()
}

pub fn list_domain_names() -> String {
    let reg = &*CORE_REGISTRY;
    let names: Vec<&str> = reg.domains.iter().map(|d| d.name).collect();
    serde_json::to_string(&names).unwrap_or_else(|_| "[]".to_string())
}

pub fn list_category_names(domain_name: &str) -> String {
    let reg = &*CORE_REGISTRY;

    if let Some(&domain_id) = reg.domain_labels.get(domain_name) {
        let names: Vec<&str> = reg
            .categories
            .iter()
            .filter(|c| c.domain == domain_id)
            .map(|c| c.name)
            .collect();

        return serde_json::to_string(&names).unwrap_or_else(|_| "[]".to_string());
    }

    "[]".to_string()
}

pub fn list_node_names(category_name: &str) -> String {
    let reg = &*CORE_REGISTRY;

    if let Some(&category_id) = reg.category_labels.get(category_name) {
        let names: Vec<&str> = reg
            .nodes
            .iter()
            .filter(|n| n.metadata.category == category_id)
            .map(|n| n.metadata.label)
            .collect();

        return serde_json::to_string(&names).unwrap_or_else(|_| "[]".to_string());
    }

    "[]".to_string()
}

#[wasm_bindgen]
extern "C" {
    #[wasm_bindgen(js_name = request_mesh_buffers)]
    fn request_mesh_buffers(mesh_handle: u32, vertex_count: u32, index_count: u32);
}

pub fn set_canvas_context(
    viewport_id: u32,
    ctx: GpuCanvasContext,
    format: GpuTextureFormat,
    width: u32,
    height: u32,
) -> Result<(), JsValue> {
    GPU_CONTEXT.with(|g| {
        if let Some(gpu) = g.borrow_mut().as_mut() {
            gpu.set_canvas_context(viewport_id, ctx, format, width, height)
        } else {
            Err(JsValue::from_str(
                "GPU context not initialized (call init_engine first)",
            ))
        }
    })
}

pub fn on_canvas_resize(viewport_id: u32, width: u32, height: u32) -> Result<(), JsValue> {
    GPU_CONTEXT.with(|g| {
        if let Some(gpu) = g.borrow_mut().as_mut() {
            gpu.on_canvas_resize(viewport_id, width, height)
        } else {
            Err(JsValue::from_str("GPU context not initialized"))
        }
    })
}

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
    GPU_CONTEXT.with(|ctx| {
        if let Some(gpu) = ctx.borrow_mut().as_mut() {
            gpu.set_mesh_buffers(
                MeshHandle(handle),
                pos,
                norm,
                uv,
                tangent,
                index,
                vertex_count,
                index_count,
            );
        } else {
            web_sys::console::error_1(&"GPU_CONTEXT missing in set_mesh_buffers".into());
        }
    });
}

pub fn upload_matcap(rgba: &Uint8Array, width: u32, height: u32) -> Result<(), JsValue> {
    let bytes = rgba.to_vec();
    GPU_CONTEXT.with(|g| {
        if let Some(gpu) = g.borrow_mut().as_mut() {
            gpu.upload_matcap(&bytes, width, height)
        } else {
            Err(JsValue::from_str("GPU context not initialized"))
        }
    })
}

pub fn set_shading_mode(mode: &str) -> Result<(), JsValue> {
    let shading_mode = match mode {
        "matcap" => ShadingMode::Matcap,
        "material" => ShadingMode::Material,
        other => {
            return Err(JsValue::from_str(&format!(
                "Unknown shading mode: {}",
                other
            )));
        }
    };
    GPU_CONTEXT.with(|g| {
        if let Some(gpu) = g.borrow_mut().as_mut() {
            gpu.set_shading_mode(shading_mode);
            Ok(())
        } else {
            Err(JsValue::from_str("GPU context not initialized"))
        }
    })
}

pub fn upload_material_shader(
    material_id: u32,
    fragment_wgsl: String,
    manifest_json: String,
) -> Result<(), JsValue> {
    with_gpu_context(|gpu| gpu.upload_material_shader(material_id, &fragment_wgsl, &manifest_json))
        .unwrap_or_else(|| Err(JsValue::from_str("GPU context not initialized")))
}

pub fn update_material_f32(material_id: u32, name: String, value: f32) -> Result<(), JsValue> {
    with_gpu_context(|gpu| gpu.update_material_uniform_f32(material_id, &name, value))
        .unwrap_or_else(|| Err(JsValue::from_str("GPU context not initialized")))
}

pub fn update_material_i32(material_id: u32, name: String, value: i32) -> Result<(), JsValue> {
    with_gpu_context(|gpu| gpu.update_material_uniform_i32(material_id, &name, value))
        .unwrap_or_else(|| Err(JsValue::from_str("GPU context not initialized")))
}

pub fn update_material_u32(material_id: u32, name: String, value: u32) -> Result<(), JsValue> {
    with_gpu_context(|gpu| gpu.update_material_uniform_u32(material_id, &name, value))
        .unwrap_or_else(|| Err(JsValue::from_str("GPU context not initialized")))
}

pub fn update_material_vec3(
    material_id: u32,
    name: String,
    x: f32,
    y: f32,
    z: f32,
) -> Result<(), JsValue> {
    with_gpu_context(|gpu| gpu.update_material_uniform_vec3(material_id, &name, [x, y, z]))
        .unwrap_or_else(|| Err(JsValue::from_str("GPU context not initialized")))
}

pub fn update_material_mat4(
    material_id: u32,
    name: String,
    values: js_sys::Float32Array,
) -> Result<(), JsValue> {
    if values.length() != 16 {
        return Err(JsValue::from_str("mat4 requires 16 values"));
    }

    let mut data = [0.0_f32; 16];
    values.copy_to(&mut data);

    with_gpu_context(|gpu| gpu.update_material_uniform_mat4(material_id, &name, data))
        .unwrap_or_else(|| Err(JsValue::from_str("GPU context not initialized")))
}

pub fn update_material_bytes(
    material_id: u32,
    name: String,
    bytes: Uint8Array,
) -> Result<(), JsValue> {
    let data = bytes.to_vec();

    with_gpu_context(|gpu| gpu.update_material_uniform_bytes(material_id, &name, &data))
        .unwrap_or_else(|| Err(JsValue::from_str("GPU context not initialized")))
}

pub fn update_material_texture_rgba8(
    material_id: u32,
    name: String,
    rgba: Uint8Array,
    width: u32,
    height: u32,
) -> Result<(), JsValue> {
    let data = rgba.to_vec();

    with_gpu_context(|gpu| {
        gpu.update_material_texture_rgba8(material_id, &name, &data, width, height)
    })
    .unwrap_or_else(|| Err(JsValue::from_str("GPU context not initialized")))
}

pub fn update_material_texture_rgba16f(
    material_id: u32,
    name: String,
    data: Uint8Array,
    width: u32,
    height: u32,
) -> Result<(), JsValue> {
    let bytes = data.to_vec();

    with_gpu_context(|gpu| {
        gpu.update_material_texture_rgba16f(material_id, &name, &bytes, width, height)
    })
    .unwrap_or_else(|| Err(JsValue::from_str("GPU context not initialized")))
}

pub fn update_material_light_data(material_id: u32, data: Uint8Array) -> Result<(), JsValue> {
    let bytes = data.to_vec();

    with_gpu_context(|gpu| gpu.update_material_light_data(material_id, &bytes))
        .unwrap_or_else(|| Err(JsValue::from_str("GPU context not initialized")))
}

pub fn update_material_light_count(material_id: u32, count: i32) -> Result<(), JsValue> {
    with_gpu_context(|gpu| gpu.update_material_light_count(material_id, count))
        .unwrap_or_else(|| Err(JsValue::from_str("GPU context not initialized")))
}

pub fn update_material_env_matrix(material_id: u32, values: Float32Array) -> Result<(), JsValue> {
    if values.length() != 16 {
        return Err(JsValue::from_str("u_envMatrix requires 16 floats"));
    }

    let mut matrix = [0.0_f32; 16];
    values.copy_to(&mut matrix);

    with_gpu_context(|gpu| gpu.update_material_env_matrix(material_id, matrix))
        .unwrap_or_else(|| Err(JsValue::from_str("GPU context not initialized")))
}

pub fn update_material_env_intensity(material_id: u32, value: f32) -> Result<(), JsValue> {
    with_gpu_context(|gpu| gpu.update_material_env_intensity(material_id, value))
        .unwrap_or_else(|| Err(JsValue::from_str("GPU context not initialized")))
}

pub fn update_material_env_mips(material_id: u32, value: i32) -> Result<(), JsValue> {
    with_gpu_context(|gpu| gpu.update_material_env_mips(material_id, value))
        .unwrap_or_else(|| Err(JsValue::from_str("GPU context not initialized")))
}

pub fn update_material_env_samples(material_id: u32, value: i32) -> Result<(), JsValue> {
    with_gpu_context(|gpu| gpu.update_material_env_samples(material_id, value))
        .unwrap_or_else(|| Err(JsValue::from_str("GPU context not initialized")))
}

pub fn update_material_refraction_two_sided(material_id: u32, value: u32) -> Result<(), JsValue> {
    with_gpu_context(|gpu| gpu.update_material_refraction_two_sided(material_id, value))
        .unwrap_or_else(|| Err(JsValue::from_str("GPU context not initialized")))
}

pub fn update_material_view_position(
    material_id: u32,
    x: f32,
    y: f32,
    z: f32,
) -> Result<(), JsValue> {
    with_gpu_context(|gpu| gpu.update_material_view_position(material_id, [x, y, z]))
        .unwrap_or_else(|| Err(JsValue::from_str("GPU context not initialized")))
}

pub fn debug_dump_material(material_id: u32) -> Promise {
    let prepared = with_gpu_context(|gpu| gpu.collect_material_debug_targets(material_id));

    let (device, queue, targets) = match prepared {
        Some(Ok(v)) => v,
        Some(Err(e)) => return future_to_promise(async move { Err(e) }),
        None => {
            return future_to_promise(async {
                Err(JsValue::from_str("GPU context not initialized"))
            });
        }
    };

    future_to_promise(async move {
        crate::core::nodes::gpu::context::materialx::debug_dump_material(device, queue, targets)
            .await?;
        Ok(JsValue::UNDEFINED)
    })
}

pub fn set_selected_handle(handle: u32) {
    GPU_CONTEXT.with(|g| {
        if let Some(gpu) = g.borrow_mut().as_mut() {
            gpu.set_selected_handle(if handle == u32::MAX {
                None
            } else {
                Some(ObjectHandle(handle))
            });
        }
    });
}

pub fn set_outline_params(outline_px: f32, red: f32, green: f32, blue: f32, alpha: f32) {
    GPU_CONTEXT.with(|g| {
        if let Some(gpu) = g.borrow_mut().as_mut() {
            if let Err(e) = gpu.set_outline_params(outline_px, red, green, blue, alpha) {
                web_sys::console::error_1(&JsValue::from_str(&format!(
                    "set_outline_params failed: {:?}",
                    e
                )));
            }
        }
    });
}

pub fn compile_graph(graph_json: &str) -> Result<(), JsValue> {
    let graph: Graph = serde_json::from_str(graph_json)
        .map_err(|e| JsValue::from_str(&format!("parse graph: {}", e)))?;

    let (tape, patch_map) = PLUGIN_REGISTRY.with(|r| {
        let plugin_registry = r.borrow();
        Compiler::compile(&graph, plugin_registry.as_ref())
    });

    EXECUTION_STATE.with(|state| {
        let mut state = state.borrow_mut();

        let (_, tape_slot, patch_slot, _) = state.split_mut();

        *tape_slot = Some(tape);
        *patch_slot = patch_map;
    });

    Ok(())
}

pub fn patch_node_value(node_id: u32, port: u32, value_json: &str) -> bool {
    let jv: Value = match serde_json::from_str(value_json) {
        Ok(v) => v,
        Err(_) => return false,
    };

    EXECUTION_STATE.with(|state| {
        let mut state = state.borrow_mut();
        let (_, tape_slot, patch_slot, _) = state.split_mut();

        let entry = match patch_slot.get(&(node_id, port)).copied() {
            Some(e) => e,
            None => return false,
        };

        if entry.needs_recompile {
            return false;
        }

        let tape = match tape_slot.as_mut() {
            Some(t) => t,
            None => return false,
        };

        match entry.dtype {
            PortDataType::Float => {
                tape.inputs[entry.slot] = (jv.as_f64().unwrap_or(0.0) as f32).to_bits();
            }
            PortDataType::Int => {
                tape.inputs[entry.slot] = jv.as_i64().unwrap_or(0) as u32;
            }
            PortDataType::Bool => {
                tape.inputs[entry.slot] = u32::from(jv.as_bool().unwrap_or(false));
            }
            PortDataType::Vec3 => {
                let Some(arr) = jv.as_array() else {
                    return false;
                };
                if arr.len() < 3 || entry.slot + 2 >= tape.inputs.len() {
                    return false;
                }
                tape.inputs[entry.slot] = (arr[0].as_f64().unwrap_or(0.0) as f32).to_bits();
                tape.inputs[entry.slot + 1] = (arr[1].as_f64().unwrap_or(0.0) as f32).to_bits();
                tape.inputs[entry.slot + 2] = (arr[2].as_f64().unwrap_or(0.0) as f32).to_bits();
            }
            PortDataType::String | PortDataType::File => {
                let s = jv.as_str().unwrap_or("");
                let bytes = s.as_bytes();

                let offset = tape.constants.len() as u32;
                tape.constants.extend_from_slice(bytes);

                if entry.slot + 1 >= tape.inputs.len() {
                    return false;
                }

                tape.inputs[entry.slot] = offset;
                tape.inputs[entry.slot + 1] = bytes.len() as u32;
            }
            _ => return false,
        }

        true
    })
}

pub fn run_tape(viewport_id: u32) -> Result<(), JsValue> {
    let gpu_ptr: *mut GpuContext = GPU_CONTEXT.with(|ctx| {
        ctx.borrow_mut()
            .as_mut()
            .map(|g| g as *mut GpuContext)
            .unwrap_or(std::ptr::null_mut())
    });

    if gpu_ptr.is_null() {
        web_sys::console::error_1(&"GPU_CONTEXT missing in run_tape".into());
        return Ok(());
    }

    let gpu_ref: &mut GpuContext = unsafe { &mut *gpu_ptr };

    EXECUTION_STATE.with(|state| {
        let mut state = state.borrow_mut();

        let (resources, tape_slot, _, runtime) = state.split_mut();

        let tape = match tape_slot.as_ref() {
            Some(t) => t,
            None => return Err(JsValue::from_str("run_tape: no compiled tape")),
        };

        let mut exec_ctx = ExecutionContext { gpu: Some(gpu_ref) };

        PLUGIN_REGISTRY.with(|r| {
            let plugin_registry = r.borrow();

            tape.run(
                viewport_id,
                resources,
                runtime.clone(),
                &mut exec_ctx,
                &OP_REGISTRY,
                plugin_registry.as_ref(),
            );
        });

        Ok(())
    })
}

pub fn set_edit_mode(active: bool) {
    GPU_CONTEXT.with(|g| {
        if let Some(gpu) = g.borrow_mut().as_mut() {
            gpu.set_edit_mode(active);
        }
    });
}

pub fn render_frame(
    viewport_id: u32,
    proj: &Float32Array,
    view: &Float32Array,
) -> Result<(), JsValue> {
    let mut proj_arr = [0f32; 16];
    let mut view_arr = [0f32; 16];

    if proj.length() != 16 || view.length() != 16 {
        return Err(JsValue::from_str("Invalid matrix length: expected 16"));
    }

    proj.copy_to(&mut proj_arr);
    view.copy_to(&mut view_arr);

    let revision = EXECUTION_STATE.with(|state| {
        state
            .borrow()
            .runtime()
            .borrow()
            .scene_entities()
            .render_revision()
    });

    // Rebuild only when the GPU copy is stale.
    let stale = with_gpu_context(|gpu| !gpu.scene_is_current(revision)).unwrap_or(false);

    let scene = stale.then(|| {
        EXECUTION_STATE.with(|state| {
            let state_ref = state.borrow();
            let rt = state_ref.runtime();
            rt.borrow()
                .scene_entities()
                .build_scene_snapshot(state_ref.resources().mesh_pool())
        })
    });

    with_gpu_context(|gpu| {
        if let Some(scene) = scene {
            gpu.sync_scene(scene, revision);
        }
        gpu.render_frame(viewport_id, &proj_arr, &view_arr)
    })
    .unwrap_or_else(|| Err(JsValue::from_str("GPU context missing")))
}

pub fn remove_overlay(object_handle: u32) {
    GPU_CONTEXT.with(|g| {
        if let Some(gpu) = g.borrow_mut().as_mut() {
            gpu.remove_overlay(ObjectHandle(object_handle));
        }
    });
}

pub fn set_overlay_mode(object_handle: u32, mode: u8) {
    GPU_CONTEXT.with(|g| {
        if let Some(gpu) = g.borrow_mut().as_mut() {
            gpu.set_overlay_mode(ObjectHandle(object_handle), mode);
        }
    });
}

pub fn get_overlay_mode(object_handle: u32) -> u8 {
    GPU_CONTEXT.with(|g| {
        g.borrow()
            .as_ref()
            .map(|gpu| gpu.get_overlay_mode(ObjectHandle(object_handle)))
            .unwrap_or(2)
    })
}

pub fn get_node_for_object(object_handle: u32) -> u32 {
    EXECUTION_STATE.with(|state| {
        state
            .borrow()
            .runtime()
            .borrow()
            .scene_entities()
            .node_for_object(ObjectHandle(object_handle))
            .map(|h| h.0)
            .unwrap_or(u32::MAX)
    })
}

pub fn get_object_for_node(node_id: u32) -> u32 {
    EXECUTION_STATE.with(|state| {
        state
            .borrow()
            .runtime()
            .borrow()
            .scene_entities()
            .object_for_node(NodeHandle(node_id))
            .map(|h| h.0)
            .unwrap_or(u32::MAX)
    })
}

pub fn set_display_node(node_id: u32) {
    EXECUTION_STATE.with(|state| {
        state
            .borrow()
            .runtime()
            .borrow_mut()
            .set_display_node(if node_id == u32::MAX {
                None
            } else {
                Some(NodeHandle(node_id))
            });
    });
}

pub fn get_display_node() -> u32 {
    EXECUTION_STATE.with(|state| {
        state
            .borrow()
            .runtime()
            .borrow()
            .display_node()
            .map(|h| h.0)
            .unwrap_or(u32::MAX)
    })
}

pub fn get_display_mesh_for_object(object_handle: ObjectHandle) -> Option<MeshHandle> {
    EXECUTION_STATE.with(|state| {
        state
            .borrow()
            .runtime()
            .borrow()
            .scene_entities()
            .display_mesh(object_handle)
    })
}

pub async fn pick_object(viewport_id: u32, pixel_x: u32, pixel_y: u32) -> u32 {
    type ViewportParams = (GpuBindGroup, GpuBindGroupLayout, u32, u32);

    let params: Option<ViewportParams> = with_gpu_context(|gpu| {
        let viewport = gpu.viewport_ref(viewport_id).ok()?;
        Some((
            viewport.camera_bind_group().ok()?.clone(),
            viewport.camera_layout().clone(),
            viewport.canvas_width(),
            viewport.canvas_height(),
        ))
    })
    .flatten();

    let Some((camera_bind_group, camera_layout, canvas_width, canvas_height)) = params else {
        return u32::MAX;
    };

    let promise: Option<Promise> = with_gpu_context(|gpu| {
        gpu.dispatch_object_pick(
            viewport_id,
            &camera_bind_group,
            camera_layout,
            canvas_width,
            canvas_height,
            pixel_x,
            pixel_y,
        )
        .ok()?;

        gpu.map_object_pick_readback(viewport_id).ok()
    })
    .flatten();

    let Some(p) = promise else {
        return u32::MAX;
    };

    if JsFuture::from(p).await.is_err() {
        return u32::MAX;
    }

    with_gpu_context(|gpu| gpu.finish_object_pick(viewport_id, false))
        .flatten()
        .map(|h| h.0)
        .unwrap_or(u32::MAX)
}

pub fn queue_selection_pick(pixel_x: u32, pixel_y: u32, additive: bool) {
    EXECUTION_STATE.with(|state| {
        let state = state.borrow();
        state
            .runtime()
            .borrow_mut()
            .set_pending_selection_pick(PendingSelectionPick {
                pixel_x,
                pixel_y,
                additive,
            });
    });
}

pub fn queue_box_select_pick(x0: u32, y0: u32, x1: u32, y1: u32, additive: bool) {
    EXECUTION_STATE.with(|state| {
        let state = state.borrow();
        state
            .runtime()
            .borrow_mut()
            .set_pending_box_pick(PendingBoxPick {
                x0,
                y0,
                x1,
                y1,
                additive,
            });
    });
}

/// Returns the current selection as a Uint32Array of element indices for the given mesh.
pub fn get_overlay_selection(mesh_handle: u32) -> Uint32Array {
    GPU_CONTEXT.with(|g| {
        let selection = g
            .borrow()
            .as_ref()
            .map(|gpu| gpu.get_overlay_selection(mesh_handle))
            .unwrap_or_default();
        let arr = Uint32Array::new_with_length(selection.len() as u32);
        arr.copy_from(&selection);
        arr
    })
}

pub fn set_node_selection_data(node_id: u32, element_type: u8, indices: Uint32Array) {
    let mut values = vec![0u32; indices.length() as usize];
    indices.copy_to(&mut values);

    EXECUTION_STATE.with(|state| {
        state
            .borrow()
            .runtime()
            .borrow_mut()
            .set_node_selection_data(node_id, element_type, values);
    });
}

pub fn get_node_selection_indices(node_id: u32) -> Uint32Array {
    EXECUTION_STATE.with(|state| {
        let runtime = state.borrow().runtime();
        let runtime = runtime.borrow();

        let indices = runtime.node_selection_indices(node_id).unwrap_or_default();

        let result = Uint32Array::new_with_length(indices.len() as u32);
        result.copy_from(indices);
        result
    })
}

pub fn get_node_selection_element_type(node_id: u32) -> u32 {
    EXECUTION_STATE.with(|state| {
        state
            .borrow()
            .runtime()
            .borrow()
            .node_selection_element_type(node_id)
            .unwrap_or(u8::MAX) as u32
    })
}

pub fn get_selection_node_ids() -> Uint32Array {
    EXECUTION_STATE.with(|state| {
        let runtime = state.borrow().runtime();
        let runtime = runtime.borrow();

        let ids = runtime.selection_node_ids();

        let result = Uint32Array::new_with_length(ids.len() as u32);

        for (index, node_id) in ids.iter().enumerate() {
            result.set_index(index as u32, *node_id);
        }

        result
    })
}

pub fn set_grid_visible(viewport_id: u32, visible: bool) -> Result<(), JsValue> {
    GPU_CONTEXT.with(|g| {
        if let Some(gpu) = g.borrow_mut().as_mut() {
            gpu.set_grid_visible(viewport_id, visible)?;
            Ok(())
        } else {
            Err(JsValue::from_str("GPU context not initialized"))
        }
    })
}

pub fn get_grid_visible(viewport_id: u32) -> bool {
    GPU_CONTEXT.with(|g| {
        g.borrow()
            .as_ref()
            .map(|gpu| gpu.get_grid_visible(viewport_id))
            .unwrap_or(true)
    })
}

pub fn debug_set_enabled(v: bool) {
    DEBUG.with(|d| d.borrow_mut().set_enabled(v));
}

pub fn debug_get_last_frame() -> String {
    DEBUG.with(|d| d.borrow().last_frame_json())
}

pub fn debug_get_all_frames() -> String {
    DEBUG.with(|d| d.borrow().all_frames_json())
}

pub fn debug_get_pending() -> String {
    DEBUG.with(|d| d.borrow().pending_json())
}

pub fn debug_flush() {
    DEBUG.with(|d| d.borrow_mut().flush());
}

pub fn debug_clear() {
    DEBUG.with(|d| d.borrow_mut().clear());
}

pub fn debug_draw_rect(x0: u32, y0: u32, x1: u32, y1: u32, r: f32, g: f32, b: f32, a: f32) {
    let (cw, ch) = with_gpu_context(|gpu| {
        gpu.viewport_ref(0)
            .map(|v| (v.canvas_width(), v.canvas_height()))
            .unwrap_or((1, 1))
    })
    .unwrap_or((1, 1));

    with_gpu_context(|gpu| {
        let color = DebugColor { r, g, b, a };
        gpu.debug_draw_list
            .push_rect_px(x0, y0, x1, y1, cw, ch, color);
    });
}

pub fn debug_draw_crosshair(px: u32, py: u32, size_px: u32, r: f32, g: f32, b: f32, a: f32) {
    let (cw, ch) = with_gpu_context(|gpu| {
        gpu.viewport_ref(0)
            .map(|v| (v.canvas_width(), v.canvas_height()))
            .unwrap_or((1, 1))
    })
    .unwrap_or((1, 1));

    with_gpu_context(|gpu| {
        let color = DebugColor { r, g, b, a };
        gpu.debug_draw_list
            .push_crosshair_px(px, py, cw, ch, size_px, color);
    });
}

pub fn debug_draw_clear() {
    with_gpu_context(|gpu| gpu.debug_draw_list.clear());
}

// Texture inspector

pub fn debug_list_textures() -> String {
    with_gpu_context(|gpu| gpu.debug_list_textures()).unwrap_or_default()
}

pub fn debug_capture_texture(name: String) -> Promise {
    match with_gpu_context(|gpu| gpu.debug_capture_texture(&name)) {
        Some(Ok(p)) => p,
        Some(Err(e)) => future_to_promise(async move { Err(e) }),
        None => future_to_promise(async {
            Err(JsValue::from_str(
                "debug_capture_texture: GPU context not initialized",
            ))
        }),
    }
}

pub fn get_scene_outliner_snapshot() -> String {
    EXECUTION_STATE.with(|state| {
        let runtime = state.borrow().runtime();
        let nodes = runtime.borrow().scene_outliner_nodes();

        serde_json::to_string(&nodes).unwrap_or_else(|_| "[]".to_string())
    })
}

pub fn get_scene_outliner_revision() -> u64 {
    EXECUTION_STATE.with(|state| state.borrow().runtime().borrow().scene_revision())
}
