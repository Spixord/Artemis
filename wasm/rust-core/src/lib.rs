use wasm_bindgen::prelude::*;

mod core;
use crate::core::primitives::{make_cube, make_uv_sphere};
use crate::core::registry::{
    insert_mesh, free_mesh,
    mesh_positions_ptr, mesh_positions_len,
    mesh_indices_ptr, mesh_indices_len,
    mesh_normals_ptr, mesh_normals_len,
    mesh_uvs_ptr, mesh_uvs_len,
    mesh_edge_pairs_ptr, mesh_edge_pairs_len, free_edge_buffer,
    Handle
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

// deduped edge pairs for overlay
#[wasm_bindgen]
pub fn edge_pairs_ptr(handle: Handle) -> *const u32 {
    mesh_edge_pairs_ptr(handle).unwrap_or(std::ptr::null())
}

#[wasm_bindgen]
pub fn edge_pairs_len(handle: Handle) -> usize {
    mesh_edge_pairs_len(handle).unwrap_or(0)
}

// free the generated edge buffer
#[wasm_bindgen]
pub fn free_edge_buffer_for_handle(handle: Handle) {
    free_edge_buffer(handle);
}

#[wasm_bindgen]
pub fn free_mesh_handle(handle: Handle) {
    free_mesh(handle);
}