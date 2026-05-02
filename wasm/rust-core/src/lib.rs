mod core;

use self::core::nodes::gpu::context::backend::GpuContext;
use crate::core::nodes::types::{CategoryId, DataType, DomainId, NodeDef};
use crate::core::registry::{CORE_REGISTRY, CoreRegistry, OP_REGISTRY};
use crate::core::resources::pools::MeshHandle;
use crate::core::runtime::graph::types::{Compiler, Graph};
use crate::core::runtime::types::{ExecutionContext, ExecutionState};
use crate::core::shading::shading::ShadingMode;
use js_sys::{Float32Array, Uint8Array, Uint32Array};
use serde_json::Value;
use std::cell::RefCell;
use wasm_bindgen::prelude::*;
use web_sys::{GpuBuffer, GpuCanvasContext, GpuDevice, GpuQueue, GpuTextureFormat};

thread_local! {
    static GPU_CONTEXT: RefCell<Option<GpuContext>> = RefCell::new(None);
    static EXECUTION_STATE: RefCell<ExecutionState> = RefCell::new(ExecutionState::default());
}

#[wasm_bindgen]
pub async fn init_engine(device: GpuDevice, queue: GpuQueue) {
    console_error_panic_hook::set_once();

    let _ = &*CORE_REGISTRY;
    let _ = &*OP_REGISTRY;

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

#[wasm_bindgen]
pub fn get_registry_schema() -> String {
    use crate::core::nodes::types::{CategoryDef, DomainDef, NodeDef};
    use serde::Serialize;
    use std::collections::HashMap;

    #[derive(Serialize)]
    struct CategorySchema {
        category: CategoryDef,
        nodes: Vec<NodeDef>,
    }

    #[derive(Serialize)]
    struct DomainSchema {
        domain: DomainDef,
        categories: Vec<CategorySchema>,
    }

    #[derive(Serialize)]
    struct RegistrySchema {
        domains: Vec<DomainSchema>,
    }

    let reg = &*CORE_REGISTRY;

    let mut category_nodes: HashMap<CategoryId, Vec<NodeDef>> = HashMap::new();
    for node in &reg.nodes {
        category_nodes
            .entry(node.metadata.category)
            .or_insert_with(Vec::new)
            .push(node.clone());
    }

    // Group categories by domain
    let mut domain_categories: HashMap<DomainId, Vec<CategoryId>> = HashMap::new();
    for category in &reg.categories {
        domain_categories
            .entry(category.domain)
            .or_insert_with(Vec::new)
            .push(category.id);
    }

    let mut domains = Vec::new();
    for domain in &reg.domains {
        let category_ids = domain_categories
            .get(&domain.id)
            .cloned()
            .unwrap_or_default();

        let mut categories = Vec::new();
        for cat_id in category_ids {
            if let Some(category) = reg.get_category(cat_id) {
                let nodes = category_nodes.get(&cat_id).cloned().unwrap_or_default();
                categories.push(CategorySchema {
                    category: category.clone(),
                    nodes,
                });
            }
        }

        // Sort categories by name
        categories.sort_by(|a, b| a.category.name.cmp(&b.category.name));

        domains.push(DomainSchema {
            domain: domain.clone(),
            categories,
        });
    }

    // Sort domains by ID
    domains.sort_by_key(|d| d.domain.id.0);

    let schema = RegistrySchema { domains };

    serde_json::to_string(&schema)
        .unwrap_or_else(|e| format!(r#"{{"error": "Failed to serialize schema: {}"}}"#, e))
}

#[wasm_bindgen]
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

#[wasm_bindgen]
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

#[wasm_bindgen]
pub fn list_domain_names() -> String {
    let reg = &*CORE_REGISTRY;
    let names: Vec<&str> = reg.domains.iter().map(|d| d.name).collect();
    serde_json::to_string(&names).unwrap_or_else(|_| "[]".to_string())
}

#[wasm_bindgen]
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

#[wasm_bindgen]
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

#[wasm_bindgen]
pub fn set_canvas_context(
    ctx: GpuCanvasContext,
    format: GpuTextureFormat,
    width: u32,
    height: u32,
) -> Result<(), JsValue> {
    GPU_CONTEXT.with(|g| {
        if let Some(gpu) = g.borrow_mut().as_mut() {
            gpu.set_canvas_context(ctx, format, width, height)
        } else {
            Err(JsValue::from_str(
                "GPU context not initialized (call init_engine first)",
            ))
        }
    })
}

#[wasm_bindgen]
pub fn on_canvas_resize(width: u32, height: u32) -> Result<(), JsValue> {
    GPU_CONTEXT.with(|g| {
        if let Some(gpu) = g.borrow_mut().as_mut() {
            gpu.on_canvas_resize(width, height)
        } else {
            Err(JsValue::from_str("GPU context not initialized"))
        }
    })
}

#[wasm_bindgen]
pub fn set_mesh_buffers(
    handle: u32,
    pos: GpuBuffer,
    norm: GpuBuffer,
    uv: GpuBuffer,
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
                index,
                vertex_count,
                index_count,
            );
        } else {
            web_sys::console::error_1(&"GPU_CONTEXT missing in set_mesh_buffers".into());
        }
    });
}

#[wasm_bindgen]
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

#[wasm_bindgen]
pub fn set_shading_mode(mode: &str) -> Result<(), JsValue> {
    let shading_mode = match mode {
        "matcap" => ShadingMode::Matcap,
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

#[wasm_bindgen]
pub fn pick_object(ndc_x: f32, ndc_y: f32, proj: &Float32Array, view: &Float32Array) -> u32 {
    if proj.length() != 16 || view.length() != 16 {
        return u32::MAX;
    }

    let mut proj_arr = [0f32; 16];
    let mut view_arr = [0f32; 16];
    proj.copy_to(&mut proj_arr);
    view.copy_to(&mut view_arr);

    GPU_CONTEXT.with(|g| {
        g.borrow().as_ref().map_or(u32::MAX, |gpu| {
            gpu.pick_object(ndc_x, ndc_y, &proj_arr, &view_arr)
        })
    })
}

#[wasm_bindgen]
pub fn set_selected_handle(handle: u32) {
    GPU_CONTEXT.with(|g| {
        if let Some(gpu) = g.borrow_mut().as_mut() {
            gpu.set_selected_handle(if handle == u32::MAX {
                None
            } else {
                Some(handle)
            });
        }
    });
}

#[wasm_bindgen]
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

fn is_geometry_node(node_def: &NodeDef) -> bool {
    let reg = &*CORE_REGISTRY;

    let Some(&geometry_domain_id) = reg.domain_labels.get("Geometry") else {
        return false;
    };

    category_belongs_to_domain(reg, node_def.metadata.category, geometry_domain_id)
}

fn category_belongs_to_domain(
    reg: &CoreRegistry,
    start_category: CategoryId,
    target_domain: DomainId,
) -> bool {
    let mut stack = vec![start_category];
    let mut visited = std::collections::HashSet::new();

    while let Some(cat_id) = stack.pop() {
        if !visited.insert(cat_id) {
            continue;
        }

        let Some(cat) = reg.get_category(cat_id) else {
            continue;
        };

        if cat.domain == target_domain {
            return true;
        }

        stack.extend(cat.parents.iter().copied());
    }

    false
}

#[wasm_bindgen]
pub fn compile_graph(graph_json: &str) -> Result<(), JsValue> {
    let graph: Graph = serde_json::from_str(graph_json)
        .map_err(|e| JsValue::from_str(&format!("parse graph: {}", e)))?;

    // allocate persistent object handles once
    EXECUTION_STATE.with(|state| {
        let mut state = state.borrow_mut();
        let (_, _, _, runtime) = state.split_mut();

        for node in &graph.nodes {
            if let Some(def) = CORE_REGISTRY.get_node(node.def_id) {
                if is_geometry_node(def) {
                    runtime.ensure_object_handle_for_node(node.id);
                }
            }
        }
    });

    let (tape, patch_map) = Compiler::compile(&graph);

    EXECUTION_STATE.with(|state| {
        let mut state = state.borrow_mut();
        let (_, tape_slot, patch_slot, _) = state.split_mut();
        *tape_slot = Some(tape);
        *patch_slot = patch_map;
    });

    Ok(())
}

#[wasm_bindgen]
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
            DataType::Float => {
                tape.inputs[entry.slot] = (jv.as_f64().unwrap_or(0.0) as f32).to_bits();
            }
            DataType::Int => {
                tape.inputs[entry.slot] = jv.as_i64().unwrap_or(0) as u32;
            }
            DataType::Bool => {
                tape.inputs[entry.slot] = u32::from(jv.as_bool().unwrap_or(false));
            }
            DataType::Vec3 => {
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
            _ => return false,
        }

        true
    })
}

#[wasm_bindgen]
pub fn set_display_node(node_id: u32) {
    EXECUTION_STATE.with(|state| {
        let mut state = state.borrow_mut();
        state
            .runtime_mut()
            .set_display_node_id(if node_id == u32::MAX {
                None
            } else {
                Some(node_id)
            });
    });
}

#[wasm_bindgen]
pub fn get_display_node() -> Result<u32, JsValue> {
    EXECUTION_STATE.with(|state| {
        let state = state.borrow();
        state
            .runtime()
            .display_node_id()
            .ok_or_else(|| JsValue::from_str("No display node found"))
    })
}

#[wasm_bindgen]
pub fn run_tape() -> Result<(), JsValue> {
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

        tape.run(resources, runtime, &mut exec_ctx, &OP_REGISTRY);

        resources.upload_dirty_meshes(gpu_ref);
        resources.rebuild_all_overlays(gpu_ref);

        Ok(())
    })
}

#[wasm_bindgen]
pub fn set_edit_mode(active: bool) {
    GPU_CONTEXT.with(|g| {
        if let Some(gpu) = g.borrow_mut().as_mut() {
            gpu.set_edit_mode(active);
        }
    });
}

#[wasm_bindgen]
pub fn render_frame(proj: &Float32Array, view: &Float32Array) -> Result<(), JsValue> {
    let mut proj_arr = [0f32; 16];
    let mut view_arr = [0f32; 16];

    if proj.length() != 16 || view.length() != 16 {
        return Err(JsValue::from_str("Invalid matrix length: expected 16"));
    }

    proj.copy_to(&mut proj_arr);
    view.copy_to(&mut view_arr);

    let active_output_handle =
        EXECUTION_STATE.with(|state| state.borrow().runtime().active_output_handle());

    GPU_CONTEXT.with(|g| {
        let mut g = g.borrow_mut();
        let gpu = g
            .as_mut()
            .ok_or_else(|| JsValue::from_str("GPU context missing"))?;

        gpu.render_frame(&proj_arr, &view_arr, active_output_handle)
    })
}

#[wasm_bindgen]
pub fn remove_overlay(object_handle: u32) {
    GPU_CONTEXT.with(|g| {
        if let Some(gpu) = g.borrow_mut().as_mut() {
            gpu.remove_overlay(object_handle);
        }
    });
}

#[wasm_bindgen]
pub fn set_overlay_mode(object_handle: u32, mode: u8) {
    GPU_CONTEXT.with(|g| {
        if let Some(gpu) = g.borrow_mut().as_mut() {
            gpu.set_overlay_mode(object_handle, mode);
        }
    });
}

#[wasm_bindgen]
pub fn get_overlay_mode(object_handle: u32) -> u8 {
    GPU_CONTEXT.with(|g| {
        g.borrow()
            .as_ref()
            .map(|gpu| gpu.get_overlay_mode(object_handle))
            .unwrap_or(2)
    })
}

#[wasm_bindgen]
pub fn get_node_for_object(object_handle: u32) -> u32 {
    EXECUTION_STATE.with(|state| {
        state
            .borrow()
            .runtime()
            .node_for_object(object_handle)
            .unwrap_or(u32::MAX)
    })
}

#[wasm_bindgen]
pub fn get_object_for_node(node_id: u32) -> u32 {
    EXECUTION_STATE.with(|state| {
        state
            .borrow()
            .runtime()
            .object_for_node(node_id)
            .unwrap_or(u32::MAX)
    })
}

#[wasm_bindgen]
pub fn set_source_mesh(handle: u32) {
    EXECUTION_STATE.with(|state| {
        state
            .borrow_mut()
            .runtime_mut()
            .set_source_mesh_handle(Some(handle));
    });
}

#[wasm_bindgen]
pub fn get_active_output_handle() -> u32 {
    EXECUTION_STATE.with(|state| {
        state
            .borrow()
            .runtime()
            .active_output_handle()
            .unwrap_or(u32::MAX)
    })
}

#[wasm_bindgen]
pub fn set_selection_indices(node_id: u32, indices: &Uint32Array) {
    EXECUTION_STATE.with(|state| {
        let mut state = state.borrow_mut();
        state.runtime_mut().set_selection(node_id, indices.to_vec());
    });
}

#[wasm_bindgen]
pub fn clear_selection_indices(node_id: u32) {
    EXECUTION_STATE.with(|state| {
        let mut state = state.borrow_mut();
        state.runtime_mut().clear_selection(node_id);
    });
}

#[wasm_bindgen]
pub fn get_selection_indices(node_id: u32) -> Uint32Array {
    EXECUTION_STATE.with(|state| {
        let state = state.borrow();
        let data = state
            .runtime()
            .selection(node_id)
            .cloned()
            .unwrap_or_default();
        let arr = Uint32Array::new_with_length(data.len() as u32);
        arr.copy_from(&data);
        arr
    })
}

#[wasm_bindgen]
pub fn dispatch_pick_overlay(
    object_handle: u32,
    pixel_x: u32,
    pixel_y: u32,
) -> Result<(), JsValue> {
    GPU_CONTEXT.with(|g| {
        g.borrow_mut()
            .as_mut()
            .ok_or_else(|| JsValue::from_str("GPU context not initialized"))?
            .dispatch_pick_overlay(object_handle, pixel_x, pixel_y)
    })
}

#[wasm_bindgen]
pub fn map_pick_readback(mesh_handle: u32) -> Result<js_sys::Promise, JsValue> {
    GPU_CONTEXT.with(|g| {
        g.borrow()
            .as_ref()
            .ok_or_else(|| JsValue::from_str("GPU context not initialized"))?
            .map_pick_readback(mesh_handle)
    })
}

#[wasm_bindgen]
pub fn finish_pick_overlay(mesh_handle: u32, additive: bool) -> u32 {
    GPU_CONTEXT.with(|g| {
        g.borrow_mut()
            .as_mut()
            .and_then(|gpu| gpu.finish_pick_overlay(mesh_handle, additive))
            .map(|(id, _mode)| id)
            .unwrap_or(u32::MAX)
    })
}

/// Returns the current selection as a Uint32Array of element indices for the given mesh.
#[wasm_bindgen]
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

#[wasm_bindgen]
pub fn set_grid_visible(visible: bool) -> Result<(), JsValue> {
    GPU_CONTEXT.with(|g| {
        if let Some(gpu) = g.borrow_mut().as_mut() {
            gpu.set_grid_visible(visible);
            Ok(())
        } else {
            Err(JsValue::from_str("GPU context not initialized"))
        }
    })
}

#[wasm_bindgen]
pub fn get_grid_visible() -> bool {
    GPU_CONTEXT.with(|g| {
        g.borrow()
            .as_ref()
            .map(|gpu| gpu.get_grid_visible())
            .unwrap_or(true)
    })
}
