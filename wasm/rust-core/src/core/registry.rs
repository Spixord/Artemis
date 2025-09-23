use once_cell::sync::Lazy;
use std::collections::HashMap;
use std::sync::Mutex;
use std::sync::atomic::{AtomicU32, Ordering};
use crate::core::mesh::Mesh;

pub type Handle = u32;

static NEXT_HANDLE: AtomicU32 = AtomicU32::new(1);
static REGISTRY: Lazy<Mutex<HashMap<Handle, Mesh>>> = Lazy::new(|| Mutex::new(HashMap::new()));

pub fn insert_mesh(mesh: Mesh) -> Handle {
    let h = NEXT_HANDLE.fetch_add(1, Ordering::Relaxed);
    let mut map = REGISTRY.lock().unwrap();
    map.insert(h, mesh);
    h
}

pub fn free_mesh(handle: Handle) {
    let mut map = REGISTRY.lock().unwrap();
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
    map.get(&handle).map(|m| m.triangles.as_ptr() as *const u32)
}

pub fn mesh_indices_len(handle: Handle) -> Option<usize> {
    let map = REGISTRY.lock().unwrap();
    map.get(&handle).map(|m| m.triangles.len())
}

pub fn mesh_normals_ptr(handle: Handle) -> Option<*const f32> {
    let map = REGISTRY.lock().unwrap();
    map.get(&handle).map(|m| m.normals.as_ptr() as *const f32)
}

pub fn mesh_normals_len(handle: Handle) -> Option<usize> {
    let map = REGISTRY.lock().unwrap();
    map.get(&handle).map(|m| m.normals.len())
}

pub fn mesh_uvs_ptr(handle: Handle) -> Option<*const f32> {
    let map = REGISTRY.lock().unwrap();
    map.get(&handle).map(|m| m.uvs.as_ptr() as *const f32)
}

pub fn mesh_uvs_len(handle: Handle) -> Option<usize> {
    let map = REGISTRY.lock().unwrap();
    map.get(&handle).map(|m| m.uvs.len())
}

// edge overlay helpers
pub fn mesh_edge_pairs_ptr(handle: Handle) -> Option<*const u32> {
    let map = REGISTRY.lock().unwrap();
    map.get(&handle).map(|m| {
        // we generate on the fly and leak into Box so pointer remains stable until freed;
        // store as Box to persist memory for wasm pointer consumption.
        let edges = m.edge_index_pairs();
        // allocate boxed slice and leak (caller must ensure to free using free_edge_buffer)
        let boxed = edges.into_boxed_slice();
        let ptr = boxed.as_ptr();
        // store boxed in a global store keyed by handle to free later
        EDGE_BUFFER_STORE.lock().unwrap().insert(handle, boxed);
        ptr
    })
}

pub fn mesh_edge_pairs_len(handle: Handle) -> Option<usize> {
    let map = REGISTRY.lock().unwrap();
    map.get(&handle).map(|m| m.edge_index_pairs().len())
}

// store boxed edge buffers so wasm pointers are stable
static EDGE_BUFFER_STORE: Lazy<Mutex<HashMap<Handle, Box<[u32]>>>> = Lazy::new(|| Mutex::new(HashMap::new()));

pub fn free_edge_buffer(handle: Handle) {
    EDGE_BUFFER_STORE.lock().unwrap().remove(&handle);
}
