mod core;

use crate::core::domains::Selection;
use crate::core::nodes::gpu::backend::GpuContext;
use crate::core::nodes::graph::types::{Compiler, Graph};
use crate::core::nodes::types::{OpCode, ResourceStack, Tape};
use crate::core::registry::{
    CORE_REGISTRY, Handle, OP_REGISTRY, export_topology_if_dirty, free_mesh,
    topology_edge_faces_len, topology_edge_faces_ptr, topology_edge_pairs_len,
    topology_edge_pairs_ptr, topology_face_centers_len, topology_face_centers_ptr,
    topology_face_ids_len, topology_face_ids_ptr, topology_face_normals_len,
    topology_face_normals_ptr, topology_face_to_edge_len, topology_face_to_edge_ptr,
    topology_triangle_face_ids_len, topology_triangle_face_ids_ptr,
    topology_vertex_face_offsets_len, topology_vertex_face_offsets_ptr, topology_vertex_faces_len,
    topology_vertex_faces_ptr,
};
use crate::core::resources::pools::{MeshHandle, MeshPool};
use crate::core::shading::shading::ShadingMode;
use js_sys::{Float32Array, Uint8Array};
use serde_json::json;
use std::any::Any;
use std::cell::RefCell;
use std::panic;
use wasm_bindgen::prelude::*;
use web_sys::{GpuBuffer, GpuCanvasContext, GpuDevice, GpuQueue, GpuTextureFormat};

#[wasm_bindgen]
extern "C" {
    #[wasm_bindgen(js_namespace = console)]
    fn log(s: &str);
}

macro_rules! console_log {
    ($($t:tt)*) => (log(&format_args!($($t)*).to_string()))
}

thread_local! {
    static GPU_CONTEXT: RefCell<Option<GpuContext>> = RefCell::new(None);
}

#[wasm_bindgen]
pub async fn init_engine(device: GpuDevice, queue: GpuQueue) {
    console_error_panic_hook::set_once();

    let _ = &*CORE_REGISTRY;
    let _ = &*OP_REGISTRY;

    core::domains::register_builtin_ops();

    match GpuContext::new(device, queue) {
        Ok(gpu) => {
            GPU_CONTEXT.with(|ctx| {
                *ctx.borrow_mut() = Some(gpu);
            });
            console_log!("Rust engine initialized");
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
pub fn compile_graph(graph_json: &str) -> Result<String, JsValue> {
    match serde_json::from_str::<Graph>(graph_json) {
        Ok(graph) => serde_json::to_string(&Compiler::compile(&graph))
            .map_err(|e| JsValue::from_str(&format!("serialize tape: {:?}", e))),
        Err(e) => Err(JsValue::from_str(&format!("parse graph: {}", e))),
    }
}

#[wasm_bindgen]
pub fn allocate_resources_for_tape(tape_json: &str) -> Result<String, JsValue> {
    use crate::core::nodes::types::OpCode;

    #[derive(serde::Serialize)]
    struct AllocDesc {
        op_index: usize,
        reg: u32,
        mesh_handle: u32,
        vertex_count: u32,
        index_count: u32,
    }

    let tape: Tape = serde_json::from_str(tape_json)
        .map_err(|e| JsValue::from_str(&format!("tape parse: {}", e)))?;

    let mut allocs: Vec<AllocDesc> = Vec::new();

    for op_idx in 0..tape.opcodes.len() {
        let opcode = OpCode::try_from(tape.opcodes[op_idx])
            .map_err(|_| JsValue::from_str("invalid opcode"))?;

        let (vertex_count, index_count) = match opcode {
            OpCode::GenerateCube => (24, 36),
        };

        let out_start = tape.output_base[op_idx] as usize;
        let out_end = if op_idx + 1 < tape.output_base.len() {
            tape.output_base[op_idx + 1] as usize
        } else {
            tape.outputs.len()
        };

        for out_i in out_start..out_end {
            let reg = tape.outputs[out_i];

            allocs.push(AllocDesc {
                op_index: op_idx,
                reg,
                mesh_handle: reg,
                vertex_count,
                index_count,
            });
        }
    }

    serde_json::to_string(&allocs)
        .map_err(|e| JsValue::from_str(&format!("serialize allocs: {:?}", e)))
}

#[wasm_bindgen]
pub fn run_tape(tape_json: &str) -> Result<(), JsValue> {
    let tape: Tape = serde_json::from_str(tape_json)
        .map_err(|e| JsValue::from_str(&format!("tape parse: {}", e)))?;

    let mut resource_stack = ResourceStack::new();
    let mut mesh_pool = MeshPool::new();

    GPU_CONTEXT.with(|ctx| {
        let opt = ctx.borrow_mut().take();
        if let Some(mut gpu_ctx) = opt {
            let mut exec_ctx = core::nodes::types::ExecutionContext {
                mode: core::nodes::types::ExecMode::Final,
                meshes: &mut mesh_pool,
                gpu: Some(&mut gpu_ctx),
            };
            tape.run(&mut resource_stack, &mut exec_ctx, &OP_REGISTRY);
            // put GPU context back
            *ctx.borrow_mut() = Some(gpu_ctx);
        } else {
            web_sys::console::error_1(&"GPU_CONTEXT missing in run_tape".into());
        }
    });

    Ok(())
}

#[wasm_bindgen]
pub fn render_frame(proj: &Float32Array, view: &Float32Array) -> Result<(), JsValue> {
    let mut proj_vec = vec![0f32; proj.length() as usize];
    proj.copy_to(proj_vec.as_mut_slice());
    let mut view_vec = vec![0f32; view.length() as usize];
    view.copy_to(view_vec.as_mut_slice());

    GPU_CONTEXT.with(|g| {
        if let Some(gpu) = g.borrow_mut().as_mut() {
            gpu.render_frame(&proj_vec, &view_vec)
        } else {
            Err(JsValue::from_str("GPU context missing"))
        }
    })
}

#[wasm_bindgen]
pub fn update_model_matrix(_handle: Handle, _mat: &Float32Array) {
    // TODO: per-mesh model matrix uniform
}

#[wasm_bindgen]
pub fn ensure_topology(handle: Handle) -> u32 {
    export_topology_if_dirty(handle).unwrap_or(0)
}

#[wasm_bindgen]
pub fn edge_pairs_ptr(handle: Handle) -> *const u32 {
    topology_edge_pairs_ptr(handle).unwrap_or(std::ptr::null())
}

#[wasm_bindgen]
pub fn edge_pairs_len(handle: Handle) -> usize {
    topology_edge_pairs_len(handle).unwrap_or(0)
}

#[wasm_bindgen]
pub fn edge_faces_ptr(handle: Handle) -> *const i32 {
    topology_edge_faces_ptr(handle).unwrap_or(std::ptr::null())
}

#[wasm_bindgen]
pub fn edge_faces_len(handle: Handle) -> usize {
    topology_edge_faces_len(handle).unwrap_or(0)
}

#[wasm_bindgen]
pub fn vertex_face_offsets_ptr(handle: Handle) -> *const u32 {
    topology_vertex_face_offsets_ptr(handle).unwrap_or(std::ptr::null())
}

#[wasm_bindgen]
pub fn vertex_face_offsets_len(handle: Handle) -> usize {
    topology_vertex_face_offsets_len(handle).unwrap_or(0)
}

#[wasm_bindgen]
pub fn vertex_faces_ptr(handle: Handle) -> *const u32 {
    topology_vertex_faces_ptr(handle).unwrap_or(std::ptr::null())
}

#[wasm_bindgen]
pub fn vertex_faces_len(handle: Handle) -> usize {
    topology_vertex_faces_len(handle).unwrap_or(0)
}

#[wasm_bindgen]
pub fn face_centers_ptr(handle: Handle) -> *const f32 {
    topology_face_centers_ptr(handle).unwrap_or(std::ptr::null())
}

#[wasm_bindgen]
pub fn face_centers_len(handle: Handle) -> usize {
    topology_face_centers_len(handle).unwrap_or(0)
}

#[wasm_bindgen]
pub fn face_normals_ptr(handle: Handle) -> *const f32 {
    topology_face_normals_ptr(handle).unwrap_or(std::ptr::null())
}

#[wasm_bindgen]
pub fn face_normals_len(handle: Handle) -> usize {
    topology_face_normals_len(handle).unwrap_or(0)
}

#[wasm_bindgen]
pub fn face_to_edge_ptr(handle: Handle) -> *const u32 {
    topology_face_to_edge_ptr(handle).unwrap_or(std::ptr::null())
}

#[wasm_bindgen]
pub fn face_to_edge_len(handle: Handle) -> usize {
    topology_face_to_edge_len(handle).unwrap_or(0)
}

#[wasm_bindgen]
pub fn triangle_face_ids_ptr(handle: Handle) -> *const u32 {
    topology_triangle_face_ids_ptr(handle).unwrap_or(std::ptr::null())
}

#[wasm_bindgen]
pub fn triangle_face_ids_len(handle: Handle) -> usize {
    topology_triangle_face_ids_len(handle).unwrap_or(0)
}

#[wasm_bindgen]
pub fn face_ids_ptr(handle: Handle) -> *const u32 {
    topology_face_ids_ptr(handle).unwrap_or(std::ptr::null())
}

#[wasm_bindgen]
pub fn face_ids_len(handle: Handle) -> usize {
    topology_face_ids_len(handle).unwrap_or(0)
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

#[wasm_bindgen]
pub fn run_op_json(
    handle: Handle,
    op_name: &str,
    selection_json: &str,
    params_json: &str,
) -> String {
    let res = panic::catch_unwind(|| {
        // parse selection
        let selection: Selection = match serde_json::from_str(selection_json) {
            Ok(s) => s,
            Err(e) => {
                return serde_json::to_string(
                    &json!({"error": format!("selection parse error: {}", e)}),
                )
                .unwrap();
            }
        };

        core::registry::run_op_on_handle(handle, op_name, selection, params_json)
            .unwrap_or_else(|e| format!("{{\"error\":\"{}\"}}", e))
    });

    res.unwrap_or_else(|panic_payload| {
        let msg = panic_to_string(panic_payload);
        serde_json::to_string(&json!({
            "error": format!("panic during run_op_json: {}", msg)
        }))
        .unwrap_or_else(|_| "{\"error\":\"panic and serialization failed\"}".to_string())
    })
}
