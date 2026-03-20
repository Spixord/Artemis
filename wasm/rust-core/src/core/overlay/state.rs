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

pub struct OverlayCpuData {
    pub indices: Vec<u32>,
    pub tri_face_ids: Vec<u32>,
    pub edge_pairs: Vec<u32>,

    pub vertex_count: u32,
    pub edge_count: u32,
    pub face_count: u32,
    pub topology_version: u32,
}

#[derive(Default)]
pub struct OverlayGpuData {
    /// tri_count × 3 u32.  group(2) binding(1).
    pub face_indices_buf: Option<GpuBuffer>,
    /// tri_count u32.  group(2) binding(2).
    pub face_ids_buf: Option<GpuBuffer>,
    pub face_tri_count: u32,

    /// edge_count × 2 u32.  group(2) binding(1).
    pub edge_pairs_buf: Option<GpuBuffer>,
    pub edge_count: u32,

    pub selection_buf: Option<GpuBuffer>,
    pub bind_group: Option<GpuBindGroup>,
    pub element_count: u32,

    // Bound as group(1) when drawing edges inside face-select mode so that
    // face-ids cannot alias edge-ids and light up spurious edges.
    pub zero_sel_buf: Option<GpuBuffer>,
    pub zero_bind_group: Option<GpuBindGroup>,

    // ── 4-byte placeholder storage buffer ────────────────────────────────────
    // Fills group(2) binding(2) for the edge topo bind group (edge_id is
    // derived as vertex_index/2u in-shader; no buffer needed).
    pub placeholder_buf: Option<GpuBuffer>,
}

pub struct OverlayHandle {
    pub mesh_handle: u32,
    pub cpu: OverlayCpuData,
    pub gpu: OverlayGpuData,
    pub mode: OverlayMode,
    pub selected: Vec<u32>,
    pub pick_state: Option<GpuPickState>,
}

impl OverlayHandle {
    pub fn new(mesh_handle: u32, cpu: OverlayCpuData) -> Self {
        Self {
            mesh_handle,
            cpu,
            gpu: OverlayGpuData::default(),
            mode: OverlayMode::Face,
            selected: Vec::new(),
            pick_state: None,
        }
    }
}
