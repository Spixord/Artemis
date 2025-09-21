use wasm_bindgen::prelude::*;

mod core;
use crate::core::mesh::Mesh;
use crate::core::primitives::{make_cube, make_sphere, make_cube_quads, make_sphere_quads, QuadMesh};
use crate::core::registry::{
    insert_mesh, insert_quad_mesh, free_mesh, free_quad_mesh,
    mesh_positions_ptr, mesh_positions_len, mesh_indices_ptr, mesh_indices_len,
    mesh_normals_ptr, mesh_normals_len,
    quad_mesh_positions_ptr, quad_mesh_positions_len,
    quad_mesh_indices_ptr, quad_mesh_indices_len,
    quad_mesh_face_normals_ptr, quad_mesh_face_normals_len,
    Handle
};

// When the `wee_alloc` feature is enabled, use `wee_alloc` as the global
// allocator.
#[cfg(feature = "wee_alloc")]
#[global_allocator]
static ALLOC: wee_alloc::WeeAlloc = wee_alloc::WeeAlloc::INIT;

#[wasm_bindgen]
extern "C" {
    fn alert(s: &str);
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

// Regular mesh creation
#[wasm_bindgen]
pub fn create_cube_handle() -> Handle {
    let mesh = make_cube();
    insert_mesh(mesh)
}

#[wasm_bindgen]
pub fn create_sphere_handle(radius: f32, width_segments: u32, height_segments: u32) -> Handle {
    let mesh = make_sphere(radius, width_segments, height_segments);
    insert_mesh(mesh)
}

// Quad mesh creation
#[wasm_bindgen]
pub fn create_cube_quad_handle() -> Handle {
    let quad_mesh = make_cube_quads();
    insert_quad_mesh(quad_mesh)
}

#[wasm_bindgen]
pub fn create_sphere_quad_handle(radius: f32, width_segments: u32, height_segments: u32) -> Handle {
    let quad_mesh = make_sphere_quads(radius, width_segments, height_segments);
    insert_quad_mesh(quad_mesh)
}

// Regular mesh data access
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

// Quad mesh data access
#[wasm_bindgen]
pub fn quad_positions_ptr(handle: Handle) -> *const f32 {
    quad_mesh_positions_ptr(handle).unwrap_or(std::ptr::null())
}

#[wasm_bindgen]
pub fn quad_positions_len(handle: Handle) -> usize {
    quad_mesh_positions_len(handle).unwrap_or(0)
}

#[wasm_bindgen]
pub fn quad_indices_ptr(handle: Handle) -> *const u32 {
    quad_mesh_indices_ptr(handle).unwrap_or(std::ptr::null())
}

#[wasm_bindgen]
pub fn quad_indices_len(handle: Handle) -> usize {
    quad_mesh_indices_len(handle).unwrap_or(0)
}

#[wasm_bindgen]
pub fn quad_face_normals_ptr(handle: Handle) -> *const f32 {
    quad_mesh_face_normals_ptr(handle).unwrap_or(std::ptr::null())
}

#[wasm_bindgen]
pub fn quad_face_normals_len(handle: Handle) -> usize {
    quad_mesh_face_normals_len(handle).unwrap_or(0)
}

// Cleanup
#[wasm_bindgen]
pub fn free_mesh_handle(handle: Handle) {
    free_mesh(handle);
}

#[wasm_bindgen]
pub fn free_quad_mesh_handle(handle: Handle) {
    free_quad_mesh(handle);
}