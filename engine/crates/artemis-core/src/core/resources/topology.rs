use crate::core::resources::mesh::Mesh;
use glam::Vec3A;
use std::collections::HashMap;

pub type Id = u32;
pub const NONE: Id = u32::MAX;

#[repr(C)]
#[derive(Clone, Copy, Debug)]
pub struct Vertex {
    halfedge: Id,
}

#[repr(C)]
#[derive(Clone, Copy, Debug)]
pub struct HalfEdge {
    vert: Id,
    twin: Id,
    next: Id,
    face: Id,
}

#[repr(C)]
#[derive(Clone, Copy, Debug)]
pub struct Face {
    halfedge: Id,
}

#[derive(Debug, Clone)]
pub struct Topology {
    vertices: Vec<Vertex>,
    halfedges: Vec<HalfEdge>,
    faces: Vec<Face>,
    non_manifold_edges: HashMap<u64, usize>,

    edge_boundary_flags: Option<Vec<u8>>,
    face_centers: Option<Vec<Vec3A>>,
    face_normals: Option<Vec<Vec3A>>,
    vertex_normals: Option<Vec<Vec3A>>,
    vertex_face_offsets: Option<Vec<u32>>,
    vertex_faces: Option<Vec<u32>>,

    edge_pairs: Vec<u32>,
    edge_faces: Vec<i32>,
}

impl Topology {
    #[inline]
    fn pack_key(a: u32, b: u32) -> u64 {
        let (mn, mx) = if a < b { (a, b) } else { (b, a) };
        ((mn as u64) << 32) | (mx as u64)
    }

    fn build_vertex_face_csr(&mut self) {
        let v_count = self.vertices.len();

        // Count faces per vertex
        let mut offsets = vec![0u32; v_count + 1];
        for fi in 0..self.faces.len() {
            for v in self.face_vertices(fi as Id) {
                offsets[v as usize + 1] += 1;
            }
        }
        // Prefix sum
        for i in 0..v_count {
            offsets[i + 1] += offsets[i];
        }

        let total = offsets[v_count] as usize;
        let mut faces_flat = vec![0u32; total];
        let mut current_pos = offsets[..v_count].to_vec();

        for fi in 0..self.faces.len() {
            for v in self.face_vertices(fi as Id) {
                let dest = current_pos[v as usize] as usize;
                faces_flat[dest] = fi as u32;
                current_pos[v as usize] += 1;
            }
        }

        self.vertex_face_offsets = Some(offsets);
        self.vertex_faces = Some(faces_flat);
    }

    fn build_edge_boundary_flags(&mut self) {
        // Build a he_id to source_vertex map first, then iterate.
        // Source of he[i] in face fi is the vert of the previous he in the loop.
        let mut he_src: Vec<Id> = vec![NONE; self.halfedges.len()];
        for (fi, face) in self.faces.iter().enumerate() {
            if face.halfedge == NONE {
                continue;
            }
            let loop_hes = self.face_halfedges(fi as Id);
            let n = loop_hes.len();
            for i in 0..n {
                let he_id = loop_hes[i] as usize;
                let prev = loop_hes[(i + n - 1) % n];
                he_src[he_id] = self.halfedges[prev as usize].vert;
            }
        }

        let mut edge_map: HashMap<u64, usize> = HashMap::new();
        let mut flags = Vec::new();
        for (hi, he) in self.halfedges.iter().enumerate() {
            let origin = he_src[hi];
            if origin == NONE {
                continue;
            }
            let key = Self::pack_key(origin, he.vert);
            let idx = *edge_map.entry(key).or_insert_with(|| {
                flags.push(0u8);
                flags.len() - 1
            });
            if he.twin == NONE {
                flags[idx] = 1;
            }
        }
        self.edge_boundary_flags = Some(flags);
    }
}

#[allow(dead_code)]
impl Topology {
    pub fn from_mesh(mesh: &Mesh) -> Self {
        let loops = mesh.loops();
        let face_counts = mesh.face_counts();

        let vertex_count = mesh.positions().len().max(loops_vertex_count(loops));
        let he_count_est: usize = face_counts.iter().map(|&c| c as usize).sum();

        let mut vertices = vec![Vertex { halfedge: NONE }; vertex_count];
        let mut halfedges: Vec<HalfEdge> = Vec::with_capacity(he_count_est);
        let mut faces: Vec<Face> = Vec::with_capacity(face_counts.len());
        let mut edge_map: HashMap<u64, Id> = HashMap::with_capacity(he_count_est);
        let mut non_manifold_edges: HashMap<u64, usize> = HashMap::new();

        let mut loop_offset = 0usize;

        for (fi, &count) in face_counts.iter().enumerate() {
            let n = count as usize;

            if n < 2 {
                // skip but keep face count aligned
                faces.push(Face { halfedge: NONE });
                loop_offset += n;
                continue;
            }

            let base_he = halfedges.len() as Id;

            // Validate all vertex indices before touching halfedges
            let verts = &loops[loop_offset..loop_offset + n];
            if verts.iter().any(|&v| v as usize >= vertex_count) {
                faces.push(Face { halfedge: NONE });
                loop_offset += n;
                continue;
            }

            // Emit one half-edge per loop vertex.
            for i in 0..n {
                let next_he = base_he + ((i + 1) % n) as Id;
                let dst = verts[(i + 1) % n];
                halfedges.push(HalfEdge {
                    vert: dst,
                    twin: NONE,
                    next: next_he,
                    face: fi as Id,
                });
            }

            faces.push(Face { halfedge: base_he });

            // Twin linking — key on the undirected edge {src, dst}
            for i in 0..n {
                let src = verts[i];
                let dst = verts[(i + 1) % n];
                let he_id = base_he + i as Id;
                let key = Self::pack_key(src, dst);

                match edge_map.get(&key) {
                    None => {
                        edge_map.insert(key, he_id);
                    }
                    Some(&other_he) => {
                        if halfedges[other_he as usize].twin == NONE {
                            halfedges[other_he as usize].twin = he_id;
                            halfedges[he_id as usize].twin = other_he;
                        } else {
                            *non_manifold_edges.entry(key).or_insert(2) += 1;
                        }
                    }
                }
            }

            loop_offset += n;
        }

        // Assign outgoing half-edge to each vertex. Prefer a boundary half-edge so
        // boundary verts point to their boundary edge, which simplifies boundary traversal.
        for (he_index, _he) in halfedges.iter().enumerate() {
            let _ = he_index;
        }

        for (fi, face) in faces.iter().enumerate() {
            if face.halfedge == NONE {
                continue;
            }
            let n = face_counts[fi] as usize;
            let base = face.halfedge as usize;
            for i in 0..n {
                let he_id = (base + i) as Id;
                let he = &halfedges[base + i];
                let prev_he = &halfedges[base + (i + n - 1) % n];
                let src_vert = prev_he.vert as usize;
                if vertices[src_vert].halfedge == NONE {
                    vertices[src_vert].halfedge = he_id;
                } else if he.twin == NONE {
                    // Boundary half-edge — prefer it so boundary verts are easily detectable.
                    vertices[src_vert].halfedge = he_id;
                }
            }
        }

        Topology {
            vertices,
            halfedges,
            faces,
            non_manifold_edges,
            edge_boundary_flags: None,
            face_centers: None,
            face_normals: None,
            vertex_normals: None,
            vertex_face_offsets: None,
            vertex_faces: None,
            edge_pairs: Vec::new(),
            edge_faces: Vec::new(),
        }
    }

    pub fn vertex_count(&self) -> usize {
        self.vertices.len()
    }
    pub fn halfedge_count(&self) -> usize {
        self.halfedges.len()
    }
    pub fn face_count(&self) -> usize {
        self.faces.len()
    }

    pub fn non_manifold_edge_count(&self) -> usize {
        self.non_manifold_edges.len()
    }

    pub fn vertex(&self, id: Id) -> Option<&Vertex> {
        self.vertices.get(id as usize)
    }

    pub fn halfedge(&self, id: Id) -> Option<&HalfEdge> {
        self.halfedges.get(id as usize)
    }

    pub fn face(&self, id: Id) -> Option<&Face> {
        self.faces.get(id as usize)
    }

    pub fn vertices(&self) -> &[Vertex] {
        &self.vertices
    }

    pub fn halfedges(&self) -> &[HalfEdge] {
        &self.halfedges
    }

    pub fn faces(&self) -> &[Face] {
        &self.faces
    }

    pub fn face_normal(&self, id: Id) -> Option<Vec3A> {
        self.face_normals.as_ref()?.get(id as usize).copied()
    }

    pub fn face_center(&self, id: Id) -> Option<Vec3A> {
        self.face_centers.as_ref()?.get(id as usize).copied()
    }

    pub fn face_normals(&self) -> Option<&[Vec3A]> {
        self.face_normals.as_deref()
    }

    pub fn face_centers(&self) -> Option<&[Vec3A]> {
        self.face_centers.as_deref()
    }

    pub fn vertex_normals(&self) -> Option<&[Vec3A]> {
        self.vertex_normals.as_deref()
    }

    pub fn vertex_face_offset(&self, face_id: Id) -> Option<u32> {
        self.vertex_face_offsets
            .as_ref()?
            .get(face_id as usize)
            .copied()
    }

    pub fn vertex_face(&self, face_id: Id) -> Option<u32> {
        self.vertex_faces.as_ref()?.get(face_id as usize).copied()
    }

    pub fn vertex_face_offsets(&self) -> Option<&[u32]> {
        self.vertex_face_offsets.as_deref()
    }

    pub fn vertex_faces(&self) -> Option<&[u32]> {
        self.vertex_faces.as_deref()
    }

    pub fn edge_pairs(&self) -> &[u32] {
        &self.edge_pairs
    }

    pub fn edge_faces(&self) -> &[i32] {
        &self.edge_faces
    }

    pub fn face_vertices_into(&self, face_id: Id, out: &mut Vec<Id>) {
        out.clear();
        let Some(face) = self.faces.get(face_id as usize) else {
            return;
        };
        if face.halfedge == NONE {
            return;
        }

        let start = face.halfedge;
        let mut curr = start;
        loop {
            out.push(self.halfedges[curr as usize].vert);
            curr = self.halfedges[curr as usize].next;
            if curr == start {
                break;
            }
        }
    }

    pub fn face_vertices(&self, face_id: Id) -> Vec<Id> {
        let mut v_ids = Vec::new();
        self.face_vertices_into(face_id, &mut v_ids);
        v_ids
    }

    pub fn face_halfedges(&self, face_id: Id) -> Vec<Id> {
        let mut he_ids = Vec::new();
        let Some(face) = self.faces.get(face_id as usize) else {
            return he_ids;
        };
        if face.halfedge == NONE {
            return he_ids;
        }

        let start = face.halfedge;
        let mut curr = start;
        loop {
            he_ids.push(curr);
            curr = self.halfedges[curr as usize].next;
            if curr == start {
                break;
            }
        }
        he_ids
    }

    pub fn vertex_outgoing_halfedge(&self, v: Id) -> Option<Id> {
        let vert = self.vertices.get(v as usize)?;
        if vert.halfedge == NONE {
            None
        } else {
            Some(vert.halfedge)
        }
    }

    pub fn is_boundary_edge_by_halfedge(&self, he: Id) -> bool {
        self.halfedges
            .get(he as usize)
            .map_or(false, |h| h.twin == NONE)
    }

    pub fn recompute_face_centers_normals(&mut self, positions: &[Vec3A]) {
        let mut centers = Vec::with_capacity(self.faces.len());
        let mut normals = Vec::with_capacity(self.faces.len());

        for fi in 0..self.faces.len() {
            let verts = self.face_vertices(fi as Id);
            if verts.is_empty() {
                centers.push(Vec3A::ZERO);
                normals.push(Vec3A::ZERO);
                continue;
            }

            let ps: Vec<Vec3A> = verts
                .iter()
                .filter_map(|&v| positions.get(v as usize).copied())
                .collect();

            if ps.len() < 3 {
                centers.push(Vec3A::ZERO);
                normals.push(Vec3A::ZERO);
                continue;
            }

            // Mean position for face centers
            let center = ps.iter().fold(Vec3A::ZERO, |acc, &p| acc + p) / ps.len() as f32;
            centers.push(center);

            // Newell's method for face normals
            let n = ps.len();
            let mut normal = Vec3A::ZERO;
            for i in 0..n {
                let cur = ps[i];
                let next = ps[(i + 1) % n];
                normal.x += (cur.y - next.y) * (cur.z + next.z);
                normal.y += (cur.z - next.z) * (cur.x + next.x);
                normal.z += (cur.x - next.x) * (cur.y + next.y);
            }

            let len = normal.length();
            normals.push(if len > 1e-8 {
                normal / len
            } else {
                Vec3A::ZERO
            });
        }

        self.face_centers = Some(centers);
        self.face_normals = Some(normals);
    }

    fn recompute_vertex_normals(&mut self) {
        let Some(face_normals) = self.face_normals.as_ref() else {
            self.vertex_normals = None;
            return;
        };

        let mut out = vec![Vec3A::ZERO; self.vertices.len()];
        let mut face_verts = Vec::new();

        for fi in 0..self.faces.len() {
            let fn_ = face_normals.get(fi).copied().unwrap_or(Vec3A::Y);
            self.face_vertices_into(fi as Id, &mut face_verts);

            for &v in &face_verts {
                if let Some(slot) = out.get_mut(v as usize) {
                    *slot += fn_;
                }
            }
        }

        for n in &mut out {
            let len = n.length();
            if len > 1e-7 {
                *n /= len;
            } else {
                *n = Vec3A::Y;
            }
        }

        self.vertex_normals = Some(out);
    }

    pub fn build_edge_pairs_and_faces(&mut self) {
        let mut he_src: Vec<Id> = vec![NONE; self.halfedges.len()];
        for (fi, face) in self.faces.iter().enumerate() {
            if face.halfedge == NONE {
                continue;
            }
            let loop_hes = self.face_halfedges(fi as Id);
            let n = loop_hes.len();
            for i in 0..n {
                he_src[loop_hes[i] as usize] =
                    self.halfedges[loop_hes[(i + n - 1) % n] as usize].vert;
            }
        }

        let mut edge_map: HashMap<u64, usize> = HashMap::new();
        let mut pairs: Vec<u32> = Vec::new();
        let mut faces: Vec<i32> = Vec::new();

        for (hi, he) in self.halfedges.iter().enumerate() {
            let origin = he_src[hi];
            if origin == NONE {
                continue;
            }

            let key = Self::pack_key(origin, he.vert);
            let idx = *edge_map.entry(key).or_insert_with(|| {
                pairs.extend_from_slice(&[origin, he.vert]);
                faces.extend_from_slice(&[-1i32; 2]);
                (pairs.len() / 2) - 1
            });

            let fval = if he.face == NONE { -1 } else { he.face as i32 };
            let slot = idx * 2;
            if faces[slot] == -1 {
                faces[slot] = fval;
            } else if faces[slot + 1] == -1 {
                faces[slot + 1] = fval;
            }
        }

        self.edge_pairs = pairs;
        self.edge_faces = faces;
    }

    pub fn validate_partial(&self) -> Result<(), String> {
        let (vlen, hlen, flen) = (
            self.vertices.len() as u32,
            self.halfedges.len() as u32,
            self.faces.len() as u32,
        );
        for (hi, he) in self.halfedges.iter().enumerate() {
            if he.vert >= vlen {
                return Err(format!("he[{}].vert oob", hi));
            }
            if he.twin != NONE && he.twin >= hlen {
                return Err(format!("he[{}].twin oob", hi));
            }
            if he.next >= hlen {
                return Err(format!("he[{}].next oob", hi));
            }
            if he.face != NONE && he.face >= flen {
                return Err(format!("he[{}].face oob", hi));
            }
        }
        Ok(())
    }

    pub fn ensure_topology_caches(&mut self) {
        if self.edge_pairs.is_empty() {
            self.build_edge_pairs_and_faces();
        }
        if self.edge_boundary_flags.is_none() {
            self.build_edge_boundary_flags();
        }
        if self.vertex_face_offsets.is_none() {
            self.build_vertex_face_csr();
        }
    }

    // build caches that require vertex positions
    pub fn ensure_geom_caches(&mut self, positions: &[Vec3A]) {
        if self.face_centers.is_none() || self.face_normals.is_none() {
            self.recompute_face_centers_normals(positions);
        }
        if self.vertex_normals.is_none() {
            self.recompute_vertex_normals();
        }
    }

    pub fn invalidate_geometry_caches(&mut self) {
        self.face_centers = None;
        self.face_normals = None;
        self.vertex_normals = None;
    }

    pub fn invalidate_caches(&mut self) {
        self.edge_boundary_flags = None;
        self.face_centers = None;
        self.face_normals = None;
        self.vertex_normals = None;
        self.vertex_face_offsets = None;
        self.vertex_faces = None;
    }
}

fn loops_vertex_count(loops: &[u32]) -> usize {
    loops
        .iter()
        .copied()
        .map(|v| v as usize + 1)
        .max()
        .unwrap_or(0)
}
