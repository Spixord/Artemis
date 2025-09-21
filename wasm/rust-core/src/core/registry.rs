use std::collections::HashMap;
use std::sync::Mutex;
use once_cell::sync::Lazy;
use std::sync::atomic::{AtomicU32, Ordering};
use crate::core::mesh::{Mesh, QuadMesh};

pub type Handle = u32;

static NEXT_HANDLE: AtomicU32 = AtomicU32::new(1);
static REGISTRY: Lazy<Mutex<HashMap<Handle, Mesh>>> = Lazy::new(|| Mutex::new(HashMap::new()));
static QUAD_REGISTRY: Lazy<Mutex<HashMap<Handle, QuadMesh>>> = Lazy::new(|| Mutex::new(HashMap::new()));

pub fn insert_mesh(mesh: Mesh) -> Handle {
    let h = NEXT_HANDLE.fetch_add(1, Ordering::Relaxed);
    let mut map = REGISTRY.lock().unwrap();
    map.insert(h, mesh);
    h
}

pub fn insert_quad_mesh(mesh: QuadMesh) -> Handle {
    let h = NEXT_HANDLE.fetch_add(1, Ordering::Relaxed);
    let mut map = QUAD_REGISTRY.lock().unwrap();
    map.insert(h, mesh);
    h
}

pub fn get_mesh_ref(handle: Handle) -> Option<std::sync::MutexGuard<'static, HashMap<Handle, Mesh>>> {
    // not used; prefer get pointers via lib.rs
    let guard = REGISTRY.lock().unwrap();
    if guard.contains_key(&handle) {
        // return guard for caller's use if needed (but we can't move guard out). Provide helper functions in lib.rs instead.
        None
    } else {
        None
    }
}

pub fn take_mesh(handle: Handle) -> Option<Mesh> {
    let mut map = REGISTRY.lock().unwrap();
    map.remove(&handle)
}

pub fn take_quad_mesh(handle: Handle) -> Option<QuadMesh> {
    let mut map = QUAD_REGISTRY.lock().unwrap();
    map.remove(&handle)
}

pub fn free_mesh(handle: Handle) {
    let mut map = REGISTRY.lock().unwrap();
    map.remove(&handle);
}

pub fn free_quad_mesh(handle: Handle) {
    let mut map = QUAD_REGISTRY.lock().unwrap();
    map.remove(&handle);
}

pub fn mesh_positions_ptr(handle: Handle) -> Option<*const f32> {
    let map = REGISTRY.lock().unwrap();
    map.get(&handle).map(|m| m.positions.as_ptr() as *const f32)
}

pub fn mesh_positions_len(handle: Handle) -> Option<usize> {
    let map = REGISTRY.lock().unwrap();
    map.get(&handle).map(|m| m.positions.len())
}

pub fn mesh_indices_ptr(handle: Handle) -> Option<*const u32> {
    let map = REGISTRY.lock().unwrap();
    map.get(&handle).map(|m| m.indices.as_ptr() as *const u32)
}

pub fn mesh_indices_len(handle: Handle) -> Option<usize> {
    let map = REGISTRY.lock().unwrap();
    map.get(&handle).map(|m| m.indices.len())
}

pub fn mesh_normals_ptr(handle: Handle) -> Option<*const f32> {
    let map = REGISTRY.lock().unwrap();
    map.get(&handle).map(|m| m.normals.as_ptr() as *const f32)
}

pub fn mesh_normals_len(handle: Handle) -> Option<usize> {
    let map = REGISTRY.lock().unwrap();
    map.get(&handle).map(|m| m.normals.len())
}

// QuadMesh pointer functions
pub fn quad_mesh_positions_ptr(handle: Handle) -> Option<*const f32> {
    let map = QUAD_REGISTRY.lock().unwrap();
    map.get(&handle).map(|m| m.positions.as_ptr() as *const f32)
}

pub fn quad_mesh_positions_len(handle: Handle) -> Option<usize> {
    let map = QUAD_REGISTRY.lock().unwrap();
    map.get(&handle).map(|m| m.positions.len())
}

pub fn quad_mesh_indices_ptr(handle: Handle) -> Option<*const u32> {
    let map = QUAD_REGISTRY.lock().unwrap();
    map.get(&handle).map(|m| m.quad_indices.as_ptr() as *const u32)
}

pub fn quad_mesh_indices_len(handle: Handle) -> Option<usize> {
    let map = QUAD_REGISTRY.lock().unwrap();
    map.get(&handle).map(|m| m.quad_indices.len())
}

pub fn quad_mesh_face_normals_ptr(handle: Handle) -> Option<*const f32> {
    let map = QUAD_REGISTRY.lock().unwrap();
    map.get(&handle).map(|m| m.face_normals.as_ptr() as *const f32)
}

pub fn quad_mesh_face_normals_len(handle: Handle) -> Option<usize> {
    let map = QUAD_REGISTRY.lock().unwrap();
    map.get(&handle).map(|m| m.face_normals.len())
}