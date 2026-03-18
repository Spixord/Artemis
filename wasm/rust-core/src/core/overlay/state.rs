use crate::core::overlay::pick_state::GpuPickState;
use web_sys::{GpuBindGroup, GpuBuffer};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(u8)]
pub enum OverlayMode {
    Vertex = 0,
    Edge = 1,
    Face = 2,
}

impl OverlayMode {
    pub fn from_u8(v: u8) -> Self {
        match v {
            0 => Self::Vertex,
            1 => Self::Edge,
            _ => Self::Face,
        }
    }
}

#[derive(Debug)]
pub struct OverlayCpuData {
    pub indices: Vec<u32>,
    pub tri_face_ids: Vec<u32>,
    pub edge_pairs: Vec<u32>,

    pub vertex_count: u32,
    pub edge_count: u32,
    pub face_count: u32,

    /// Bumped by Mesh::mark_dirty. GpuPickState uses this to know when to
    /// re-upload topology buffers.
    pub topology_version: u32,
}

impl OverlayCpuData {
    pub fn invalidate(&mut self) {
        self.indices.clear();
        self.tri_face_ids.clear();
        self.edge_pairs.clear();
    }
}

#[derive(Debug)]
pub struct OverlayGpuData {
    pub edge_index_buf: Option<GpuBuffer>,
    /// Per-vertex edge id (f32), parallel to the edge index buffer vertices.
    pub edge_id_buf: Option<GpuBuffer>,
    pub edge_count: u32,

    /// Indexed draw: u32 index buffer for face triangles.
    pub face_index_buf: Option<GpuBuffer>,
    /// Per-vertex face id (f32), parallel to the face index buffer vertices.
    pub face_id_buf: Option<GpuBuffer>,
    pub face_tri_count: u32,

    pub selection_buf: Option<GpuBuffer>,
    pub element_count: u32,

    pub bind_group: Option<GpuBindGroup>,
}

impl OverlayGpuData {
    pub fn new() -> Self {
        Self {
            edge_index_buf: None,
            edge_id_buf: None,
            edge_count: 0,
            face_index_buf: None,
            face_id_buf: None,
            face_tri_count: 0,
            selection_buf: None,
            element_count: 0,
            bind_group: None,
        }
    }
}

impl Default for OverlayGpuData {
    fn default() -> Self {
        Self::new()
    }
}

#[derive(Debug)]
pub struct OverlayHandle {
    pub mesh_handle: u32,
    pub mode: OverlayMode,
    pub cpu: OverlayCpuData,
    pub gpu: OverlayGpuData,
    pub selected: Vec<u32>,
    pub pick_state: Option<GpuPickState>,
}

impl OverlayHandle {
    pub fn new(mesh_handle: u32, cpu: OverlayCpuData) -> Self {
        Self {
            mesh_handle,
            mode: OverlayMode::Face,
            cpu,
            gpu: OverlayGpuData::new(),
            selected: Vec::new(),
            pick_state: None,
        }
    }
}
