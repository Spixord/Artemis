use crate::core::mesh::Mesh;
use crate::core::domains::{OpCtx, PreviewResult, Selection};
use once_cell::sync::Lazy;
use std::collections::HashMap;
use std::sync::{
    atomic::{AtomicU32, Ordering},
    Mutex,
};

pub type Handle = u32;

static NEXT_HANDLE: AtomicU32 = AtomicU32::new(1);
static REGISTRY: Lazy<Mutex<HashMap<Handle, Mesh>>> = Lazy::new(|| Mutex::new(HashMap::new()));

pub fn insert_mesh(mesh: Mesh) -> Handle {
    let h = NEXT_HANDLE.fetch_add(1, Ordering::Relaxed);
    REGISTRY.lock().unwrap().insert(h, mesh);
    h
}

pub fn free_mesh(handle: Handle) {
    REGISTRY.lock().unwrap().remove(&handle);
}

pub fn with_mesh<T, F>(handle: Handle, f: F) -> Option<T>
where
    F: FnOnce(&Mesh) -> T,
{
    REGISTRY.lock().unwrap().get(&handle).map(f)
}

pub fn with_mesh_mut<T, F>(handle: Handle, f: F) -> Option<T>
where
    F: FnOnce(&mut Mesh) -> T,
{
    REGISTRY.lock().unwrap().get_mut(&handle).map(f)
}

// Pointer access helpers for FFI
macro_rules! mesh_ptr {
    ($name:ident, $field:ident, $type:ty) => {
        pub fn $name(handle: Handle) -> Option<*const $type> {
            with_mesh(handle, |m| m.$field.as_ptr())
        }
    };
}

macro_rules! mesh_len {
    ($name:ident, $field:ident) => {
        pub fn $name(handle: Handle) -> Option<usize> {
            with_mesh(handle, |m| m.$field.len())
        }
    };
}

mesh_ptr!(mesh_positions_ptr, positions, f32);
mesh_len!(mesh_positions_len, positions);

mesh_ptr!(mesh_indices_ptr, triangles, u32);
mesh_len!(mesh_indices_len, triangles);

mesh_ptr!(mesh_normals_ptr, normals, f32);
mesh_len!(mesh_normals_len, normals);

mesh_ptr!(mesh_uvs_ptr, uvs, f32);
mesh_len!(mesh_uvs_len, uvs);

mesh_ptr!(mesh_loops_ptr, loops, u32);
mesh_len!(mesh_loops_len, loops);

mesh_ptr!(mesh_face_counts_ptr, face_counts, u32);
mesh_len!(mesh_face_counts_len, face_counts);

pub fn mesh_topology_version(handle: Handle) -> Option<u32> {
    with_mesh(handle, |m| m.topology_version())
}

pub fn export_topology_if_dirty(handle: Handle) -> Option<u32> {
    with_mesh_mut(handle, |m| {
        m.ensure_topology();
        m.topology_version()
    })
}

// Topology cache accessors
pub fn topology_edge_pairs_ptr(handle: Handle) -> Option<*const u32> {
    with_mesh_mut(handle, |m| {
        m.ensure_topology_and_caches();
        if m.edge_pairs.is_empty() {
            None
        } else {
            Some(m.edge_pairs.as_ptr())
        }
    })
    .flatten()
}

pub fn topology_edge_pairs_len(handle: Handle) -> Option<usize> {
    with_mesh(handle, |m| m.edge_pairs.len())
}

pub fn topology_edge_faces_ptr(handle: Handle) -> Option<*const i32> {
    with_mesh_mut(handle, |m| {
        m.ensure_topology_and_caches();
        if m.edge_faces.is_empty() {
            None
        } else {
            Some(m.edge_faces.as_ptr())
        }
    })
    .flatten()
}

pub fn topology_edge_faces_len(handle: Handle) -> Option<usize> {
    with_mesh(handle, |m| m.edge_faces.len())
}

pub fn topology_triangle_face_ids_ptr(handle: Handle) -> Option<*const u32> {
    with_mesh_mut(handle, |m| {
        m.ensure_topology_and_caches();
        if m.triangle_face_id.is_empty() {
            None
        } else {
            Some(m.triangle_face_id.as_ptr())
        }
    })
    .flatten()
}

pub fn topology_triangle_face_ids_len(handle: Handle) -> Option<usize> {
    with_mesh(handle, |m| m.triangle_face_id.len())
}

pub fn topology_face_ids_ptr(handle: Handle) -> Option<*const u32> {
    with_mesh_mut(handle, |m| {
        m.ensure_topology_and_caches();
        if m.face_ids.is_empty() {
            None
        } else {
            Some(m.face_ids.as_ptr())
        }
    })
    .flatten()
}

pub fn topology_face_ids_len(handle: Handle) -> Option<usize> {
    with_mesh(handle, |m| m.face_ids.len())
}

// Generic topology pointer accessors
macro_rules! topology_cache_ptr {
    ($name:ident, $getter:expr, $type:ty) => {
        pub fn $name(handle: Handle) -> Option<*const $type> {
            with_mesh_mut(handle, |m| m.topology_ptr($getter)).flatten()
        }
    };
}

macro_rules! topology_cache_len {
    ($name:ident, $getter:expr) => {
        pub fn $name(handle: Handle) -> Option<usize> {
            with_mesh_mut(handle, |m| {
                let len = m.topology_len($getter);
                if len > 0 { Some(len) } else { None }
            })
            .flatten()
        }
    };
}

topology_cache_ptr!(
    topology_vertex_face_offsets_ptr,
    |t| t.vertex_face_offsets.as_ref(),
    u32
);
topology_cache_len!(topology_vertex_face_offsets_len, |t| t
    .vertex_face_offsets
    .as_ref());

topology_cache_ptr!(topology_vertex_faces_ptr, |t| t.vertex_faces.as_ref(), u32);
topology_cache_len!(topology_vertex_faces_len, |t| t.vertex_faces.as_ref());

topology_cache_ptr!(topology_face_centers_ptr, |t| t.face_centers.as_ref(), f32);
topology_cache_len!(topology_face_centers_len, |t| t.face_centers.as_ref());

topology_cache_ptr!(topology_face_normals_ptr, |t| t.face_normals.as_ref(), f32);
topology_cache_len!(topology_face_normals_len, |t| t.face_normals.as_ref());

topology_cache_ptr!(topology_face_to_edge_ptr, |t| t.face_to_edge.as_ref(), u32);
topology_cache_len!(topology_face_to_edge_len, |t| t.face_to_edge.as_ref());

/// Run an operator in preview mode on an owned mesh handle.
/// Returns preview result without committing changes.
pub fn run_op_preview_on_handle(
    handle: Handle,
    op_name: &str,
    selection: Selection,
    params_json: &str,
    seq: u32,
) -> Result<PreviewResult, String> {
    // Get the mesh, clone it, and release the lock immediately
    let (mesh_clone, version) = {
        let registry = REGISTRY.lock().unwrap();
        let mesh = registry
            .get(&handle)
            .ok_or_else(|| format!("mesh handle {} not found", handle))?;
        (mesh.clone(), mesh.topology_version())
    };
    // Lock released here

    // Now work on the cloned mesh without holding any registry locks
    let mut cloned_mesh = mesh_clone;
    let mut ctx = OpCtx {
        mesh: &mut cloned_mesh,
        mesh_version: version,
    };

    // Call dispatch_preview - this can now safely acquire registry lock
    crate::core::domains::dispatch_preview(op_name, &mut ctx, &selection, params_json, seq)
}

/// Run an operator on an owned mesh handle.
/// This constructs an OpCtx and dispatches to core::ops::dispatch which will
/// execute the op, apply its returned snapshot and return a JSON result string.
pub fn run_op_on_handle(
    handle: Handle,
    op_name: &str,
    selection: Selection,
    params_json: &str,
) -> Result<String, String> {
    with_mesh_mut(handle, |m| {
        let version = m.topology_version();

        let mut ctx = OpCtx {
            mesh: m,
            mesh_version: version,
        };

        crate::core::domains::dispatch(op_name, &mut ctx, &selection, params_json)
    })
    .ok_or_else(|| format!("mesh handle {} not found", handle))?
}
