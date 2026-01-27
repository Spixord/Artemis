use crate::core::domains::modeling::prelude::MeshSnapshot;
use serde::{Deserialize, Serialize};

/// Preview result containing optimized data for real-time updates
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PreviewResult {
    /// Incremental sequence number for ordering
    pub seq: u32,

    /// Whether topology changed (requires full geometry rebuild)
    pub topology_changed: bool,

    /// Full mesh data (always present for now since extrude changes topology)
    pub full_snapshot: MeshSnapshot,

    /// Estimated computation time in microseconds
    pub compute_time_us: u64,

    /// Number of vertices affected
    pub vertex_count: usize,
}

impl PreviewResult {
    pub fn from_snapshot(snapshot: MeshSnapshot, seq: u32, compute_time_us: u64) -> Self {
        let vertex_count = snapshot.positions.len() / 3;
        PreviewResult {
            seq,
            topology_changed: true,
            full_snapshot: snapshot,
            compute_time_us,
            vertex_count,
        }
    }

    pub fn from_deltas(
        positions: Vec<f32>,
        seq: u32,
        compute_time_us: u64,
        vertex_count: usize,
    ) -> Self {
        // For delta-only updates, create a minimal snapshot
        PreviewResult {
            seq,
            topology_changed: false,
            full_snapshot: MeshSnapshot {
                positions,
                normals: Vec::new(),
                uvs: Vec::new(),
                indices: Vec::new(),
                loops: Vec::new(),
                face_counts: Vec::new(),
            },
            compute_time_us,
            vertex_count,
        }
    }
}

/// Preview mode for operations
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PreviewMode {
    /// Execute and commit changes
    Commit,
    /// Generate preview without committing
    Preview,
}
