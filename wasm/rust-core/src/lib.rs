mod core;

use crate::core::domains::Selection;
use crate::core::nodes::gpu::backend::GpuContext;
use crate::core::registry::{
    export_topology_if_dirty, free_mesh, topology_edge_faces_len, topology_edge_faces_ptr, topology_edge_pairs_len,
    topology_edge_pairs_ptr, topology_face_centers_len, topology_face_centers_ptr,
    topology_face_ids_len, topology_face_ids_ptr, topology_face_normals_len,
    topology_face_normals_ptr, topology_face_to_edge_len, topology_face_to_edge_ptr,
    topology_triangle_face_ids_len, topology_triangle_face_ids_ptr, topology_vertex_face_offsets_len,
    topology_vertex_face_offsets_ptr, topology_vertex_faces_len, topology_vertex_faces_ptr,
    Handle,
};
use crate::core::resources::pools::MeshHandle;
use serde_json::json;
use std::any::Any;
use std::cell::RefCell;
use std::panic;
use wasm_bindgen::prelude::*;
use web_sys::{GpuBuffer, GpuDevice, GpuQueue};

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

    core::domains::register_builtin_ops();

    let gpu = GpuContext::new(device, queue);

    GPU_CONTEXT.with(|ctx| {
        *ctx.borrow_mut() = Some(gpu);
    });

    console_log!("Rust initialized");
}

#[wasm_bindgen]
pub fn set_mesh_buffers(
    handle: Handle,
    pos: GpuBuffer,
    norm: GpuBuffer,
    uv: GpuBuffer,
    vertex_count: u32,
) {
    GPU_CONTEXT.with(|ctx| {
        if let Some(gpu) = ctx.borrow_mut().as_mut() {
            gpu.set_mesh_buffers(MeshHandle(handle), pos, norm, uv, vertex_count);
        }
    });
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
