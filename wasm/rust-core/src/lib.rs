use crate::core::ops::Selection;
use wasm_bindgen::prelude::*;

mod core;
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
    console_log!("WASM core initialized");
    // register ops (make sure register_builtin_ops is pub in core::ops)
    crate::core::ops::register_builtin_ops();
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
#[wasm_bindgen]
pub fn run_op_json(
    handle: Handle,
    op_name: &str,
    selection_json: &str,
    params_json: &str,
) -> String {
    // parse selection JSON into Selection struct
    let sel: Selection = match serde_json::from_str(selection_json) {
        Ok(s) => s,
        Err(e) => return format!("{{\"error\":\"selection parse error: {}\"}}", e),
    };

    core::registry::run_op_on_handle(handle, op_name, sel, params_json)
        .unwrap_or_else(|e| format!("{{\"error\":\"{}\"}}", e))
}
