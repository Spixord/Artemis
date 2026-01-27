mod core;

use crate::core::domains::Selection;
use serde_json::json;
use std::any::Any;
use std::panic;
use wasm_bindgen::prelude::*;

use crate::core::primitives::{make_cube, make_uv_sphere};
use crate::core::registry::{
    export_topology_if_dirty, free_mesh, insert_mesh, mesh_face_counts_len, mesh_face_counts_ptr,
    mesh_indices_len, mesh_indices_ptr, mesh_loops_len, mesh_loops_ptr, mesh_normals_len,
    mesh_normals_ptr, mesh_positions_len, mesh_positions_ptr, mesh_topology_version,
    mesh_uvs_len, mesh_uvs_ptr, topology_edge_faces_len, topology_edge_faces_ptr,
    topology_edge_pairs_len, topology_edge_pairs_ptr, topology_face_centers_len,
    topology_face_centers_ptr, topology_face_ids_len, topology_face_ids_ptr,
    topology_face_normals_len, topology_face_normals_ptr, topology_face_to_edge_len,
    topology_face_to_edge_ptr, topology_triangle_face_ids_len, topology_triangle_face_ids_ptr,
    topology_vertex_face_offsets_len, topology_vertex_face_offsets_ptr,
    topology_vertex_faces_len, topology_vertex_faces_ptr, Handle,
};

#[wasm_bindgen]
pub fn wasm_memory() -> JsValue {
    // returns the WebAssembly.Memory object to JS
    wasm_bindgen::memory().into()
}

#[wasm_bindgen]
extern "C" {
    #[wasm_bindgen(js_namespace = console)]
    fn log(s: &str);
}

macro_rules! console_log {
    ($($t:tt)*) => (log(&format_args!($($t)*).to_string()))
}

#[wasm_bindgen]
pub fn init() {
    console_error_panic_hook::set_once();

    console_log!("WASM core initialized");
    // register ops (make sure register_builtin_ops is pub in core::ops)
    crate::core::domains::register_builtin_ops();
}

#[wasm_bindgen]
pub fn create_cube_handle(size: f32) -> Handle {
    let mesh = make_cube(size);
    insert_mesh(mesh)
}

#[wasm_bindgen]
pub fn create_sphere_handle(radius: f32, width_segments: u32, height_segments: u32) -> Handle {
    let mesh = make_uv_sphere(radius, width_segments as usize, height_segments as usize);
    insert_mesh(mesh)
}

#[wasm_bindgen]
pub fn positions_ptr(handle: Handle) -> *const f32 {
    mesh_positions_ptr(handle).unwrap_or(std::ptr::null())
}

#[wasm_bindgen]
pub fn positions_len(handle: Handle) -> usize {
    mesh_positions_len(handle).unwrap_or(0)
}

#[wasm_bindgen]
pub fn indices_ptr(handle: Handle) -> *const u32 {
    mesh_indices_ptr(handle).unwrap_or(std::ptr::null())
}

#[wasm_bindgen]
pub fn indices_len(handle: Handle) -> usize {
    mesh_indices_len(handle).unwrap_or(0)
}

#[wasm_bindgen]
pub fn normals_ptr(handle: Handle) -> *const f32 {
    mesh_normals_ptr(handle).unwrap_or(std::ptr::null())
}

#[wasm_bindgen]
pub fn normals_len(handle: Handle) -> usize {
    mesh_normals_len(handle).unwrap_or(0)
}

#[wasm_bindgen]
pub fn uvs_ptr(handle: Handle) -> *const f32 {
    mesh_uvs_ptr(handle).unwrap_or(std::ptr::null())
}

#[wasm_bindgen]
pub fn uvs_len(handle: Handle) -> usize {
    mesh_uvs_len(handle).unwrap_or(0)
}

#[wasm_bindgen]
pub fn topology_version(handle: Handle) -> u32 {
    mesh_topology_version(handle).unwrap_or(0)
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
pub fn loops_ptr(handle: Handle) -> *const u32 {
    mesh_loops_ptr(handle).unwrap_or(std::ptr::null())
}

#[wasm_bindgen]
pub fn loops_len(handle: Handle) -> usize {
    mesh_loops_len(handle).unwrap_or(0)
}

#[wasm_bindgen]
pub fn face_counts_ptr(handle: Handle) -> *const u32 {
    mesh_face_counts_ptr(handle).unwrap_or(std::ptr::null())
}

#[wasm_bindgen]
pub fn face_counts_len(handle: Handle) -> usize {
    mesh_face_counts_len(handle).unwrap_or(0)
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
        let sel: Selection = match serde_json::from_str(selection_json) {
            Ok(s) => s,
            Err(e) => {
                return serde_json::to_string(
                    &json!({"error": format!("selection parse error: {}", e)}),
                )
                .unwrap();
            }
        };

        match core::registry::run_op_preview_on_handle(handle, op_name, sel, params_json, seq) {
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
pub fn cancel_preview(handle: Handle, seq: u32) {
    // Future: track active preview tasks and cancel them
    // For now, client-side sequence checking handles this
    console_log!("Preview cancelled: seq={}", seq);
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
        let sel: Selection = match serde_json::from_str(selection_json) {
            Ok(s) => s,
            Err(e) => {
                return serde_json::to_string(
                    &json!({"error": format!("selection parse error: {}", e)}),
                )
                .unwrap();
            }
        };

        core::registry::run_op_on_handle(handle, op_name, sel, params_json)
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
