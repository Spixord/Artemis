mod core;
use crate::core::mesh::Mesh;
use crate::core::primitives;
use crate::core::registry;
use wasm_bindgen::prelude::*;

#[wasm_bindgen(start)]
pub fn start() {
    console_error_panic_hook::set_once();
}

/// Create cube, store in registry, return handle
#[wasm_bindgen]
pub fn create_cube_handle() -> u32 {
    let mesh = primitives::make_cube();
    registry::insert_mesh(mesh)
}

/// Create sphere, store in registry, return handle
#[wasm_bindgen]
pub fn create_sphere_handle(radius: f32, width_segments: u32, height_segments: u32) -> u32 {
    let mesh = primitives::make_sphere(radius, width_segments, height_segments);
    registry::insert_mesh(mesh)
}

/// Free a handle and its memory
#[wasm_bindgen]
pub fn free_mesh(handle: u32) {
    registry::free_mesh(handle);
}

/// Pointer & length getters (return 0 if invalid)
#[wasm_bindgen]
pub fn positions_ptr(handle: u32) -> u32 {
    match registry::mesh_positions_ptr(handle) {
        Some(p) => p as usize as u32,
        None => 0,
    }
}
#[wasm_bindgen]
pub fn positions_len(handle: u32) -> u32 {
    match registry::mesh_positions_len(handle) {
        Some(l) => l as u32,
        None => 0,
    }
}
#[wasm_bindgen]
pub fn indices_ptr(handle: u32) -> u32 {
    match registry::mesh_indices_ptr(handle) {
        Some(p) => p as usize as u32,
        None => 0,
    }
}
#[wasm_bindgen]
pub fn indices_len(handle: u32) -> u32 {
    match registry::mesh_indices_len(handle) {
        Some(l) => l as u32,
        None => 0,
    }
}
#[wasm_bindgen]
pub fn normals_ptr(handle: u32) -> u32 {
    match registry::mesh_normals_ptr(handle) {
        Some(p) => p as usize as u32,
        None => 0,
    }
}
#[wasm_bindgen]
pub fn normals_len(handle: u32) -> u32 {
    match registry::mesh_normals_len(handle) {
        Some(l) => l as u32,
        None => 0,
    }
}
