use crate::core::mesh::Mesh;
use crate::core::ops::triangulation::triangulate_snapshot;
use crate::core::ops::{compute_uvs_snapshot, compute_vertex_normals_snapshot, UVProjection};

pub struct MeshBuilder {
    mesh: Mesh,
    current_face: Vec<u32>,
}

impl MeshBuilder {
    pub fn new() -> Self {
        Self {
            mesh: Mesh::new(),
            current_face: Vec::new(),
        }
    }

    /// Add a vertex to the working mesh. Returns the vertex index.
    pub fn add_vertex(&mut self, x: f32, y: f32, z: f32) -> u32 {
        self.mesh.add_position(x, y, z)
    }

    pub fn begin_face(&mut self) {
        self.current_face.clear();
    }

    pub fn push_face_vertex(&mut self, vid: u32) {
        self.current_face.push(vid);
    }

    pub fn close_face(&mut self) {
        if self.current_face.len() >= 3 {
            self.mesh.face_counts.push(self.current_face.len() as u32);
            self.mesh.loops.extend_from_slice(&self.current_face);
            self.mesh.mark_dirty();
        }
        self.current_face.clear();
    }

    /// Finalize the builder and return a constructed Mesh.
    /// This uses the snapshot-style utilities to compute triangles, normals and UVs.
    pub fn finalize(mut self, projection: UVProjection) -> Mesh {
        // 1) Triangulate into a snapshot and write triangle indices back into mesh
        let tri_snap = triangulate_snapshot(&self.mesh);
        self.mesh.triangles = tri_snap.indices;

        // Ensure normals array exists (vertex-count * 3 floats)
        let vcount = self.mesh.vertex_count();
        if self.mesh.normals.len() < vcount * 3 {
            self.mesh.normals.resize(vcount * 3, 0.0);
        }

        // Ensure uvs array exists (loop-count * 2 floats)
        let loop_count = self.mesh.loops.len();
        if self.mesh.uvs.len() < loop_count * 2 {
            self.mesh.uvs.resize(loop_count * 2, 0.0);
        }

        // If normals are all zero, compute them via snapshot and copy back
        let needs_normals = self.mesh.normals.iter().all(|&n| n == 0.0);
        if needs_normals {
            let n_snap = compute_vertex_normals_snapshot(&self.mesh);
            if n_snap.normals.len() == vcount * 3 {
                self.mesh.normals = n_snap.normals;
            } else {
                // fallback: keep zeros but log (non-panicking)
                eprintln!("compute_vertex_normals_snapshot returned unexpected length");
            }
        }

        // If UVs are all zero, compute per-loop UVs via snapshot and copy back
        let needs_uvs = self.mesh.uvs.iter().all(|&u| u == 0.0);
        if needs_uvs {
            let uv_snap = compute_uvs_snapshot(&self.mesh, projection);
            // uv_snap.uvs is per-loop flattened (loop_count * 2)
            if uv_snap.uvs.len() >= loop_count * 2 {
                // copy exactly loop_count * 2 floats
                self.mesh.uvs = uv_snap.uvs.into_iter().take(loop_count * 2).collect();
            } else {
                // if snapshot produced fewer UVs than expected, expand and fill remaining with 0
                let mut out = vec![0.0f32; loop_count * 2];
                for i in 0..uv_snap.uvs.len().min(out.len()) {
                    out[i] = uv_snap.uvs[i];
                }
                self.mesh.uvs = out;
                eprintln!(
                    "compute_uvs_snapshot produced partial UVs (got {}, expected {})",
                    uv_snap.uvs.len(),
                    loop_count * 2
                );
            }
        }

        // Rebuild topology caches (mesh methods)
        self.mesh.ensure_topology_and_caches();

        self.mesh
    }
}

impl Default for MeshBuilder {
    fn default() -> Self {
        Self::new()
    }
}
