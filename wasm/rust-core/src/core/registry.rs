use crate::core::mesh::Mesh;
use once_cell::sync::Lazy;
use std::collections::HashMap;
use std::sync::Mutex;
use std::sync::atomic::{AtomicU32, Ordering};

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

pub fn mesh_topology_version(handle: Handle) -> Option<u32> {
    let map = REGISTRY.lock().unwrap();
    map.get(&handle).map(|m| m.topology_version)
}

pub fn export_topology_if_dirty(handle: Handle) -> Option<u32> {
    let mut map = REGISTRY.lock().unwrap();
    map.get_mut(&handle).map(|m| {
        m.ensure_topology();
        m.topology_version
    })
}

pub fn topology_edge_pairs_ptr(handle: Handle) -> Option<*const u32> {
    let mut map = REGISTRY.lock().unwrap();
    map.get_mut(&handle).map(|m| {
        let topology = m.ensure_topology();
        topology.edge_pairs.as_ptr()
    })
}

pub fn topology_edge_pairs_len(handle: Handle) -> Option<usize> {
    let mut map = REGISTRY.lock().unwrap();
    map.get_mut(&handle).map(|m| {
        let topology = m.ensure_topology();
        topology.edge_pairs.len()
    })
}

pub fn topology_edge_faces_ptr(handle: Handle) -> Option<*const i32> {
    let mut map = REGISTRY.lock().unwrap();
    map.get_mut(&handle).map(|m| {
        let topology = m.ensure_topology();
        topology.edge_faces.as_ptr()
    })
}

pub fn topology_edge_faces_len(handle: Handle) -> Option<usize> {
    let mut map = REGISTRY.lock().unwrap();
    map.get_mut(&handle).map(|m| {
        let topology = m.ensure_topology();
        topology.edge_faces.len()
    })
}

pub fn topology_vertex_face_offsets_ptr(handle: Handle) -> Option<*const u32> {
    let mut map = REGISTRY.lock().unwrap();
    map.get_mut(&handle).map(|m| {
        let topology = m.ensure_topology();
        topology.vertex_face_offsets.as_ptr()
    })
}

pub fn topology_vertex_face_offsets_len(handle: Handle) -> Option<usize> {
    let mut map = REGISTRY.lock().unwrap();
    map.get_mut(&handle).map(|m| {
        let topology = m.ensure_topology();
        topology.vertex_face_offsets.len()
    })
}

pub fn topology_vertex_faces_ptr(handle: Handle) -> Option<*const u32> {
    let mut map = REGISTRY.lock().unwrap();
    map.get_mut(&handle).map(|m| {
        let topology = m.ensure_topology();
        topology.vertex_faces.as_ptr()
    })
}

pub fn topology_vertex_faces_len(handle: Handle) -> Option<usize> {
    let mut map = REGISTRY.lock().unwrap();
    map.get_mut(&handle).map(|m| {
        let topology = m.ensure_topology();
        topology.vertex_faces.len()
    })
}

pub fn topology_face_centers_ptr(handle: Handle) -> Option<*const f32> {
    let mut map = REGISTRY.lock().unwrap();
    map.get_mut(&handle).map(|m| {
        let topology = m.ensure_topology();
        topology.face_centers.as_ptr()
    })
}

pub fn topology_face_centers_len(handle: Handle) -> Option<usize> {
    let mut map = REGISTRY.lock().unwrap();
    map.get_mut(&handle).map(|m| {
        let topology = m.ensure_topology();
        topology.face_centers.len()
    })
}

pub fn topology_face_normals_ptr(handle: Handle) -> Option<*const f32> {
    let mut map = REGISTRY.lock().unwrap();
    map.get_mut(&handle).map(|m| {
        let topology = m.ensure_topology();
        topology.face_normals.as_ptr()
    })
}

pub fn topology_face_normals_len(handle: Handle) -> Option<usize> {
    let mut map = REGISTRY.lock().unwrap();
    map.get_mut(&handle).map(|m| {
        let topology = m.ensure_topology();
        topology.face_normals.len()
    })
}

pub fn topology_face_to_edge_ptr(handle: Handle) -> Option<*const u32> {
    let mut map = REGISTRY.lock().unwrap();
    map.get_mut(&handle).map(|m| {
        let topology = m.ensure_topology();
        topology.face_to_edge.as_ptr()
    })
}

pub fn topology_face_to_edge_len(handle: Handle) -> Option<usize> {
    let mut map = REGISTRY.lock().unwrap();
    map.get_mut(&handle).map(|m| {
        let topology = m.ensure_topology();
        topology.face_to_edge.len()
    })
}

pub fn topology_triangle_face_ids_ptr(handle: Handle) -> Option<*const u32> {
    let mut map = REGISTRY.lock().unwrap();
    map.get_mut(&handle).map(|m| {
        let topology = m.ensure_topology();
        topology.triangle_face_id.as_ptr()
    })
}

pub fn topology_triangle_face_ids_len(handle: Handle) -> Option<usize> {
    let mut map = REGISTRY.lock().unwrap();
    map.get_mut(&handle).map(|m| {
        let topology = m.ensure_topology();
        topology.triangle_face_id.len()
    })
}

pub fn topology_face_ids_ptr(handle: Handle) -> Option<*const u32> {
    let mut map = REGISTRY.lock().unwrap();
    map.get_mut(&handle).map(|m| {
        let topology = m.ensure_topology();
        topology.face_ids.as_ptr()
    })
}

pub fn topology_face_ids_len(handle: Handle) -> Option<usize> {
    let mut map = REGISTRY.lock().unwrap();
    map.get_mut(&handle).map(|m| {
        let topology = m.ensure_topology();
        topology.face_ids.len()
    })
}
