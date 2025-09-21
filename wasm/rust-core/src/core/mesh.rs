use serde::{Deserialize, Serialize};
pub use crate::core::primitives::QuadMesh;  // Re-export QuadMesh

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Mesh {
    pub positions: Vec<f32>,
    pub indices: Vec<u32>,
    pub normals: Vec<f32>,
    // future: uvs, corner_normals, stable_ids, attributes...
}

impl Mesh {
    pub fn new() -> Self {
        Self {
            positions: Vec::new(),
            indices: Vec::new(),
            normals: Vec::new(),
        }
    }

    pub fn with_capacity(vert_count: usize, idx_count: usize) -> Self {
        Self {
            positions: Vec::with_capacity(vert_count * 3),
            indices: Vec::with_capacity(idx_count),
            normals: Vec::with_capacity(vert_count * 3),
        }
    }

    pub fn vertex_count(&self) -> usize {
        self.positions.len() / 3
    }

    pub fn index_count(&self) -> usize {
        self.indices.len()
    }
}