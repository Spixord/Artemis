use crate::core::mesh::Mesh;
use crate::core::topology::Id;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MeshSnapshot {
    pub positions: Vec<f32>,
    pub normals: Vec<f32>,
    pub uvs: Vec<f32>,
    pub indices: Vec<u32>,
    pub loops: Vec<u32>,
    pub face_counts: Vec<u32>,
}

impl Default for MeshSnapshot {
    fn default() -> Self {
        MeshSnapshot {
            positions: Vec::new(),
            normals: Vec::new(),
            uvs: Vec::new(),
            indices: Vec::new(),
            loops: Vec::new(),
            face_counts: Vec::new(),
        }
    }
}

/// Operation execution context
pub struct OpCtx<'a> {
    pub mesh: &'a mut Mesh,
    pub mesh_version: u32,
}

impl<'a> OpCtx<'a> {
    pub fn topology(&mut self) -> &mut crate::core::topology::Topology {
        self.mesh.topology_mut()
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum Scope {
    Vertex,
    Edge,
    Face,
    Loop,
    Component,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Selection {
    pub scope: Scope,
    pub handles: Vec<Id>,
}
