use crate::core::picking::mesh_elements::state::OverlayCpuData;
use crate::core::resources::scene_object::SceneSnapshot;
use crate::core::runtime::types::{RenderCommand, SelectionValue};
use artemis_plugin_api::{MeshHandle, ObjectHandle};
use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize)]
pub struct Versioned<T> {
    pub revision: u64,
    pub data: Vec<T>,
}

/// Only the parts that changed since the last upload of this mesh.
#[derive(Serialize, Deserialize)]
pub struct MeshUpload {
    pub handle: MeshHandle,
    pub vertex_count: u32,
    pub index_count: u32,
    pub positions: Option<Versioned<f32>>,
    pub normals: Option<Versioned<f32>>,
    pub uvs: Option<Versioned<f32>>,
    pub tangents: Option<Versioned<f32>>,
    pub indices: Option<Versioned<u32>>,
    pub overlay: Option<OverlayCpuData>,
}

impl MeshUpload {
    /// `newer` was generated after `self`, so its fields win and the rest stay.
    pub fn merge(&mut self, newer: MeshUpload) {
        self.vertex_count = newer.vertex_count;
        self.index_count = newer.index_count;
        self.positions = newer.positions.or(self.positions.take());
        self.normals = newer.normals.or(self.normals.take());
        self.uvs = newer.uvs.or(self.uvs.take());
        self.tangents = newer.tangents.or(self.tangents.take());
        self.indices = newer.indices.or(self.indices.take());
        self.overlay = newer.overlay.or(self.overlay.take());
    }
}

#[derive(Serialize, Deserialize)]
pub struct SceneUpdate {
    pub revision: u64,
    pub snapshot: SceneSnapshot,
}

#[derive(Default, Serialize, Deserialize)]
pub struct GraphFrame {
    pub mesh_uploads: Vec<MeshUpload>,
    pub scene: Option<SceneUpdate>,
    pub commands: Vec<RenderCommand>,
}

/// Completed GPU pick, sent back to the graph for validation and commit.
#[derive(Serialize, Deserialize)]
pub struct PickResult {
    pub node_id: u32,
    pub selection: SelectionValue,
    pub display_revision: u64,
    pub object_handle: ObjectHandle,
    pub indices: Vec<u32>,
    pub element_type: u8,
}
