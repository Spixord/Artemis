use crate::core::mesh::Mesh;
use crate::core::ops::{triangulate_mesh, compute_vertex_normals, compute_uvs, UVProjection};

/// Builder that accumulates vertices and faces and then finalizes into Mesh.
pub struct MeshBuilder {
    mesh: Mesh,
    // temporary per-face accumulation
    current_face: Vec<u32>,
}

impl MeshBuilder {
    pub fn new() -> Self {
        Self {
            mesh: Mesh::new(),
            current_face: Vec::new(),
        }
    }

    /// add a vertex position. returns vertex index
    pub fn add_vertex(&mut self, x: f32, y: f32, z: f32) -> u32 {
        let idx = (self.mesh.positions.len() / 3) as u32;
        self.mesh.positions.push(x);
        self.mesh.positions.push(y);
        self.mesh.positions.push(z);
        idx
    }

    /// begin a face
    pub fn begin_face(&mut self) {
        self.current_face.clear();
    }

    /// push one vertex index into current face
    pub fn push_face_vertex(&mut self, vid: u32) {
        self.current_face.push(vid);
    }

    /// close current face and append to mesh loops / counts
    pub fn close_face(&mut self) {
        if self.current_face.len() >= 3 {
            self.mesh.face_counts.push(self.current_face.len() as u32);
            self.mesh.loops.extend_from_slice(&self.current_face);
            // ensure uvs capacity matches loops if you want per-loop UVs.
            // we use duplicated vertices so ensure uvs will later resize to vertex_count.
        }
        self.current_face.clear();
    }

    /// run triangulation, compute normals, and project UVs
    pub fn finalize(mut self, projection: UVProjection) -> Mesh {
        triangulate_mesh(&mut self.mesh);
        compute_vertex_normals(&mut self.mesh);
        compute_uvs(&mut self.mesh, projection);
        self.mesh
    }
}
