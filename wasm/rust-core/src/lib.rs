mod core;

use crate::core::domains::Selection;
use crate::core::nodes::gpu::backend::GpuContext;
use crate::core::nodes::graph::types::{Compiler, Graph};
use crate::core::nodes::types::{ExecutionContext, ResourceStack, Tape};
use crate::core::registry::{CORE_REGISTRY, Handle, OP_REGISTRY, free_mesh};
use crate::core::resources::pools::{MeshHandle, MeshPool};
use crate::core::shading::shading::ShadingMode;
use js_sys::{Float32Array, Uint8Array, Uint32Array};
use serde_json::json;
use std::any::Any;
use std::cell::RefCell;
use std::panic;
use wasm_bindgen::prelude::*;
use web_sys::{GpuBuffer, GpuCanvasContext, GpuDevice, GpuQueue, GpuTextureFormat};

thread_local! {
    static GPU_CONTEXT: RefCell<Option<GpuContext>> = RefCell::new(None);
}

#[wasm_bindgen]
pub async fn init_engine(device: GpuDevice, queue: GpuQueue) {
    console_error_panic_hook::set_once();

    let _ = &*CORE_REGISTRY;
    let _ = &*OP_REGISTRY;

    // core::domains::register_builtin_ops();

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

    let mut category_nodes: HashMap<core::nodes::types::CategoryId, Vec<NodeDef>> = HashMap::new();
    for node in &reg.nodes {
        category_nodes
            .entry(node.metadata.category)
            .or_insert_with(Vec::new)
            .push(node.clone());
    }

    // Group categories by domain
    let mut domain_categories: HashMap<
        core::nodes::types::DomainId,
        Vec<core::nodes::types::CategoryId>,
    > = HashMap::new();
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
pub fn set_mesh_buffers(
    handle: Handle,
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
pub fn pick_object(ndc_x: f32, ndc_y: f32, proj: &Float32Array, view: &Float32Array) -> u32 {
    if proj.length() != 16 || view.length() != 16 {
        return 0;
    }
    let mut proj_arr = [0f32; 16];
    let mut view_arr = [0f32; 16];
    proj.copy_to(&mut proj_arr);
    view.copy_to(&mut view_arr);
    GPU_CONTEXT.with(|g| {
        g.borrow()
            .as_ref()
            .map_or(0, |gpu| gpu.pick_object(ndc_x, ndc_y, &proj_arr, &view_arr))
    })
}

#[wasm_bindgen]
pub fn set_selected_handle(handle: u32) {
    GPU_CONTEXT.with(|g| {
        if let Some(gpu) = g.borrow_mut().as_mut() {
            gpu.set_selected_handle(if handle == 0 {
                None
            } else {
                Some((handle - 1) as usize)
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

#[wasm_bindgen]
pub fn compile_graph(graph_json: &str) -> Result<String, JsValue> {
    match serde_json::from_str::<Graph>(graph_json) {
        Ok(graph) => serde_json::to_string(&Compiler::compile(&graph))
            .map_err(|e| JsValue::from_str(&format!("serialize tape: {:?}", e))),
        Err(e) => Err(JsValue::from_str(&format!("parse graph: {}", e))),
    }
}

#[wasm_bindgen]
pub fn run_tape(tape_json: &str) -> Result<(), JsValue> {
    let tape: Tape = serde_json::from_str(tape_json)
        .map_err(|e| JsValue::from_str(&format!("tape parse: {}", e)))?;

    let mut resource_stack = ResourceStack::new();
    let mut mesh_pool = MeshPool::new();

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

    let mut exec_ctx = ExecutionContext {
        mode: core::nodes::types::ExecMode::Final,
        meshes: &mut mesh_pool,
        gpu: Some(gpu_ref),
        pending_selection: None,
    };

    tape.run(&mut resource_stack, &mut exec_ctx, &OP_REGISTRY);

    let gpu_ref2: &mut GpuContext = unsafe { &mut *gpu_ptr };
    for slot in resource_stack.meshes.iter() {
        if let Some(handle) = slot {
            if let Some(mesh) = mesh_pool.get_mut(*handle) {
                gpu_ref2.rebuild_overlay(handle.0, mesh);
            }
        }
    }

    Ok(())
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

    GPU_CONTEXT.with(|g| {
        let mut g = g.borrow_mut();
        let gpu = g
            .as_mut()
            .ok_or_else(|| JsValue::from_str("GPU context missing"))?;

        gpu.render_frame(&proj_arr, &view_arr)
    })
}

#[wasm_bindgen]
pub fn remove_overlay(mesh_handle: u32) {
    GPU_CONTEXT.with(|g| {
        if let Some(gpu) = g.borrow_mut().as_mut() {
            gpu.remove_overlay(mesh_handle);
        }
    });
}

#[wasm_bindgen]
pub fn set_overlay_mode(mesh_handle: u32, mode: u8) {
    GPU_CONTEXT.with(|g| {
        if let Some(gpu) = g.borrow_mut().as_mut() {
            gpu.set_overlay_mode(mesh_handle, mode);
        }
    });
}

#[wasm_bindgen]
pub fn get_overlay_mode(mesh_handle: u32) -> u8 {
    GPU_CONTEXT.with(|g| {
        g.borrow()
            .as_ref()
            .map(|gpu| gpu.get_overlay_mode(mesh_handle))
            .unwrap_or(2)
    })
}

#[wasm_bindgen]
pub fn dispatch_pick_overlay(
    mesh_handle: u32,
    ndc_x: f32,
    ndc_y: f32,
    proj: &Float32Array,
    view: &Float32Array,
    threshold: f32,
) -> Result<(), JsValue> {
    if proj.length() != 16 || view.length() != 16 {
        return Err(JsValue::from_str("Invalid matrix length: expected 16"));
    }
    let mut proj_arr = [0f32; 16];
    let mut view_arr = [0f32; 16];
    proj.copy_to(&mut proj_arr);
    view.copy_to(&mut view_arr);

    GPU_CONTEXT.with(|g| {
        g.borrow_mut()
            .as_mut()
            .ok_or_else(|| JsValue::from_str("GPU context not initialized"))?
            .dispatch_pick_overlay(mesh_handle, ndc_x, ndc_y, &proj_arr, &view_arr, threshold)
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
pub fn free_mesh_handle(handle: Handle) {
    free_mesh(handle);
}

// helper to extract a panic message
fn panic_to_string(p: Box<dyn Any + Send>) -> String {
    if let Some(s) = p.downcast_ref::<&str>() {
        s.to_string()
    } else if let Some(s) = p.downcast_ref::<String>() {
        s.clone()
    } else {
        "Box<dyn Any> panic (non-string)".to_string()
    }
}

#[wasm_bindgen]
pub fn run_op_preview_json(
    handle: Handle,
    op_name: &str,
    selection_json: &str,
    params_json: &str,
    seq: u32,
) -> String {
    let res = panic::catch_unwind(|| {
        let selection: Selection = match serde_json::from_str(selection_json) {
            Ok(s) => s,
            Err(e) => {
                return serde_json::to_string(
                    &json!({"error": format!("selection parse error: {}", e)}),
                )
                .unwrap();
            }
        };

        match core::registry::run_op_preview_on_handle(handle, op_name, selection, params_json, seq)
        {
            Ok(preview) => serde_json::to_string(&preview)
                .unwrap_or_else(|e| format!("{{\"error\":\"serialization error: {}\"}}", e)),
            Err(e) => format!("{{\"error\":\"{}\"}}", e),
        }
    });

    match res {
        Ok(s) => s,
        Err(panic_payload) => {
            let msg = panic_to_string(panic_payload);
            // include seq to help correlate
            serde_json::to_string(&json!({
                "error": format!("panic during run_op_preview_json: {}", msg),
                "seq": seq
            }))
            .unwrap_or_else(|_| "{\"error\":\"panic and serialization failed\"}".to_string())
        }
    }
}

// #[wasm_bindgen]
// pub fn run_op_json(
//     handle: Handle,
//     op_name: &str,
//     selection_json: &str,
//     params_json: &str,
// ) -> String {
//     let res = panic::catch_unwind(|| {
//         // parse selection
//         let selection: Selection = match serde_json::from_str(selection_json) {
//             Ok(s) => s,
//             Err(e) => {
//                 return serde_json::to_string(
//                     &json!({"error": format!("selection parse error: {}", e)}),
//                 )
//                 .unwrap();
//             }
//         };
//
//         core::registry::run_op_on_handle(handle, op_name, selection, params_json)
//             .unwrap_or_else(|e| format!("{{\"error\":\"{}\"}}", e))
//     });
//
//     res.unwrap_or_else(|panic_payload| {
//         let msg = panic_to_string(panic_payload);
//         serde_json::to_string(&json!({
//             "error": format!("panic during run_op_json: {}", msg)
//         }))
//         .unwrap_or_else(|_| "{\"error\":\"panic and serialization failed\"}".to_string())
//     })
// }
