use crate::core::mesh::Mesh;
use std::collections::HashMap;

pub type Id = u32;
pub const NONE: Id = u32::MAX;

#[repr(C)]
#[derive(Clone, Copy, Debug)]
pub struct Vertex {
    pub halfedge: Id,
}

#[repr(C)]
#[derive(Clone, Copy, Debug)]
pub struct HalfEdge {
    pub vert: Id,
    pub twin: Id,
    pub next: Id,
    pub face: Id,
}

#[repr(C)]
#[derive(Clone, Copy, Debug)]
pub struct Face {
    pub halfedge: Id,
}

#[derive(Debug, Clone)]
pub struct Topology {
    pub vertices: Vec<Vertex>,
    pub halfedges: Vec<HalfEdge>,
    pub faces: Vec<Face>,
    pub version: u64,
    pub non_manifold_edges: HashMap<u64, usize>,

    pub edge_boundary_flags: Option<Vec<u8>>,
    pub face_centers: Option<Vec<f32>>,
    pub face_normals: Option<Vec<f32>>,
    pub face_to_edge: Option<Vec<Id>>,
    pub vertex_face_offsets: Option<Vec<u32>>,
    pub vertex_faces: Option<Vec<u32>>,
}

impl Topology {
    #[inline]
    fn pack_key(a: u32, b: u32) -> u64 {
        let (mn, mx) = if a < b { (a, b) } else { (b, a) };
        ((mn as u64) << 32) | (mx as u64)
    }

    pub fn create_vertex(&mut self, outgoing_halfedge: Id) -> Id {
        let id = self.vertices.len() as Id;
        self.vertices.push(Vertex {
            halfedge: outgoing_halfedge,
        });
        id
    }

    pub fn create_face(&mut self, he: Id) -> Id {
        let id = self.faces.len() as Id;
        self.faces.push(Face { halfedge: he });
        id
    }

    pub fn create_halfedge(&mut self, vert: Id, twin: Id, next: Id, face: Id) -> Id {
        let id = self.halfedges.len() as Id;
        self.halfedges.push(HalfEdge {
            vert,
            twin,
            next,
            face,
        });
        id
    }

    pub fn face_vertices(&self, face_id: Id) -> Option<[Id; 3]> {
        let face = self.faces.get(face_id as usize)?;
        if face.halfedge == NONE {
            return None;
        }

        let he0 = face.halfedge as usize;
        let he1 = self.halfedges.get(he0)?.next as usize;
        let he2 = self.halfedges.get(he1)?.next as usize;

        Some([
            self.halfedges[he0].vert,
            self.halfedges[he1].vert,
            self.halfedges[he2].vert,
        ])
    }

    pub fn face_halfedges(&self, face_id: Id) -> Option<[Id; 3]> {
        let face = self.faces.get(face_id as usize)?;
        if face.halfedge == NONE {
            return None;
        }

        let he0 = face.halfedge;
        let he1 = self.halfedges.get(he0 as usize)?.next;
        let he2 = self.halfedges.get(he1 as usize)?.next;

        Some([he0, he1, he2])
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

    pub fn from_mesh(mesh: &Mesh) -> Self {
        let vertex_count = mesh.positions().len() / 3;
        let tri_count = mesh.triangles().len() / 3;

        let mut vertices = vec![Vertex { halfedge: NONE }; vertex_count];
        let mut halfedges = Vec::with_capacity(tri_count * 3);
        let mut faces = Vec::with_capacity(tri_count);
        let mut edge_map: HashMap<u64, Id> = HashMap::with_capacity(tri_count * 3);
        let mut non_manifold_edges: HashMap<u64, usize> = HashMap::new();

        for fi in 0..tri_count {
            let ti = fi * 3;
            let [a, b, c] = [
                mesh.triangles()[ti],
                mesh.triangles()[ti + 1],
                mesh.triangles()[ti + 2],
            ];

            if a as usize >= vertex_count
                || b as usize >= vertex_count
                || c as usize >= vertex_count
                || a == b
                || b == c
                || c == a
            {
                faces.push(Face { halfedge: NONE });
                continue;
            }

            let base_he = halfedges.len() as Id;

            halfedges.push(HalfEdge {
                vert: b,
                twin: NONE,
                face: fi as Id,
                next: base_he + 1,
            });
            halfedges.push(HalfEdge {
                vert: c,
                twin: NONE,
                face: fi as Id,
                next: base_he + 2,
            });
            halfedges.push(HalfEdge {
                vert: a,
                twin: NONE,
                face: fi as Id,
                next: base_he,
            });

            faces.push(Face { halfedge: base_he });

            for (i, &(u, v)) in [(a, b), (b, c), (c, a)].iter().enumerate() {
                let key = Self::pack_key(u, v);
                let he_id = base_he + i as Id;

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
        }

        for (he_index, he) in halfedges.iter().enumerate() {
            let target = he.vert as usize;
            if vertices[target].halfedge == NONE {
                vertices[target].halfedge = if he.twin != NONE {
                    he.twin
                } else {
                    he_index as Id
                };
            }
        }

        Topology {
            vertices,
            halfedges,
            faces,
            version: 0,
            non_manifold_edges,
            edge_boundary_flags: None,
            face_centers: None,
            face_normals: None,
            face_to_edge: None,
            vertex_face_offsets: None,
            vertex_faces: None,
        }
    }

    pub fn invalidate_caches(&mut self) {
        self.edge_boundary_flags = None;
        self.face_centers = None;
        self.face_normals = None;
        self.face_to_edge = None;
        self.vertex_face_offsets = None;
        self.vertex_faces = None;
        self.version = self.version.wrapping_add(1);
    }

    pub fn ensure_caches(&mut self, positions: &[f32]) {
        if self.face_centers.is_none() || self.face_normals.is_none() {
            self.recompute_face_centers_normals(positions);
        }
        if self.face_to_edge.is_none() {
            self.build_face_to_edge();
        }
        if self.edge_boundary_flags.is_none() {
            self.build_edge_boundary_flags();
        }
        if self.vertex_face_offsets.is_none() {
            self.build_vertex_face_csr();
        }
    }

    pub fn recompute_face_centers_normals(&mut self, positions: &[f32]) {
        let mut centers = Vec::with_capacity(self.faces.len() * 3);
        let mut normals = Vec::with_capacity(self.faces.len() * 3);

        for face in &self.faces {
            if face.halfedge == NONE {
                centers.extend_from_slice(&[0.0; 3]);
                normals.extend_from_slice(&[0.0; 3]);
                continue;
            }

            let Some([v0, v1, v2]) = self.face_vertices(face.halfedge as Id) else {
                centers.extend_from_slice(&[0.0; 3]);
                normals.extend_from_slice(&[0.0; 3]);
                continue;
            };

            let get_pos = |v: Id| -> [f32; 3] {
                let i = v as usize * 3;
                [positions[i], positions[i + 1], positions[i + 2]]
            };

            let [p0, p1, p2] = [get_pos(v0), get_pos(v1), get_pos(v2)];

            centers.push((p0[0] + p1[0] + p2[0]) / 3.0);
            centers.push((p0[1] + p1[1] + p2[1]) / 3.0);
            centers.push((p0[2] + p1[2] + p2[2]) / 3.0);

            let u = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
            let v = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
            let n = [
                u[1] * v[2] - u[2] * v[1],
                u[2] * v[0] - u[0] * v[2],
                u[0] * v[1] - u[1] * v[0],
            ];
            let len = (n[0] * n[0] + n[1] * n[1] + n[2] * n[2]).sqrt();

            if len > 1e-8 {
                normals.extend_from_slice(&[n[0] / len, n[1] / len, n[2] / len]);
            } else {
                normals.extend_from_slice(&[0.0; 3]);
            }
        }

        self.face_centers = Some(centers);
        self.face_normals = Some(normals);
    }

    pub fn get_face_normal(&self, face_id: Id) -> Option<[f32; 3]> {
        let normals = self.face_normals.as_ref()?;
        let base = face_id as usize * 3;
        if base + 2 < normals.len() {
            Some([normals[base], normals[base + 1], normals[base + 2]])
        } else {
            None
        }
    }

    pub fn get_face_center(&self, face_id: Id) -> Option<[f32; 3]> {
        let centers = self.face_centers.as_ref()?;
        let base = face_id as usize * 3;
        if base + 2 < centers.len() {
            Some([centers[base], centers[base + 1], centers[base + 2]])
        } else {
            None
        }
    }

    pub fn face_normals_slice(&self) -> Option<&[f32]> {
        self.face_normals.as_deref()
    }

    pub fn face_centers_slice(&self) -> Option<&[f32]> {
        self.face_centers.as_deref()
    }

    fn build_face_to_edge(&mut self) {
        let mut f2e = Vec::with_capacity(self.faces.len() * 3);
        for face in &self.faces {
            if let Some(hes) = self.face_halfedges(face.halfedge) {
                f2e.extend_from_slice(&hes);
            } else {
                f2e.extend_from_slice(&[NONE; 3]);
            }
        }
        self.face_to_edge = Some(f2e);
    }

    fn build_vertex_face_csr(&mut self) {
        let mut lists: Vec<Vec<u32>> = vec![Vec::new(); self.vertices.len()];

        for (fi, face) in self.faces.iter().enumerate() {
            if let Some([v0, v1, v2]) = self.face_vertices(fi as Id) {
                lists[v0 as usize].push(fi as u32);
                lists[v1 as usize].push(fi as u32);
                lists[v2 as usize].push(fi as u32);
            }
        }

        let mut offsets = vec![0u32];
        let mut faces_flat = Vec::new();

        for l in lists {
            faces_flat.extend_from_slice(&l);
            offsets.push(offsets.last().unwrap() + l.len() as u32);
        }

        self.vertex_face_offsets = Some(offsets);
        self.vertex_faces = Some(faces_flat);
    }

    fn build_edge_boundary_flags(&mut self) {
        let mut edge_map: HashMap<u64, (usize, bool)> = HashMap::new();
        let mut flags = Vec::new();

        for (he_i, he) in self.halfedges.iter().enumerate() {
            let next = self.halfedges[he.next as usize].next as usize;
            let origin = self.halfedges[next].vert;
            let key = Self::pack_key(origin, he.vert);

            let (idx, is_boundary) = edge_map.entry(key).or_insert_with(|| {
                flags.push(0u8);
                (flags.len() - 1, false)
            });

            if he.twin == NONE {
                flags[*idx] = 1;
            }
        }

        self.edge_boundary_flags = Some(flags);
    }

    pub fn compute_edge_pairs_and_faces(&self) -> (Vec<Id>, Vec<i32>) {
        let mut edge_map: HashMap<u64, usize> = HashMap::new();
        let mut pairs = Vec::new();
        let mut faces = Vec::new();

        for he in &self.halfedges {
            let next = self.halfedges[he.next as usize].next as usize;
            let origin = self.halfedges[next].vert;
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

        (pairs, faces)
    }

    pub fn validate_partial(&self) -> Result<(), String> {
        let (vlen, hlen, flen) = (
            self.vertices.len() as u32,
            self.halfedges.len() as u32,
            self.faces.len() as u32,
        );

        for (hi, he) in self.halfedges.iter().enumerate() {
            if he.vert >= vlen {
                return Err(format!("halfedge[{}].vert={} >= {}", hi, he.vert, vlen));
            }
            if he.twin != NONE && he.twin >= hlen {
                return Err(format!("halfedge[{}].twin out of range", hi));
            }
            if he.next >= hlen {
                return Err(format!("halfedge[{}].next out of range", hi));
            }
            if he.face != NONE && he.face >= flen {
                return Err(format!("halfedge[{}].face out of range", hi));
            }
        }

        Ok(())
    }
}
