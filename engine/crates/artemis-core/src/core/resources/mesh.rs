use crate::core::picking::mesh_elements::state::OverlayCpuData;
use crate::core::resources::topology::Topology;
use crate::core::runtime::frame::{MeshUpload, Versioned};
use artemis_shared::handles::MeshHandle;
use glam::{Vec2, Vec3A};
use std::cell::{Ref, RefCell, RefMut};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(transparent)]
pub struct MeshDirty(u8);

impl MeshDirty {
    pub const NONE: Self = Self(0);
    pub const POSITIONS: Self = Self(1 << 0);
    pub const NORMALS: Self = Self(1 << 1);
    pub const UVS: Self = Self(1 << 2);
    pub const TANGENTS: Self = Self(1 << 3);
    pub const INDICES: Self = Self(1 << 4);
    pub const TOPOLOGY: Self = Self(1 << 5);
    pub const FACE_METADATA: Self = Self(1 << 6);

    pub const ALL: Self = Self(
        Self::POSITIONS.0
            | Self::NORMALS.0
            | Self::UVS.0
            | Self::TANGENTS.0
            | Self::INDICES.0
            | Self::TOPOLOGY.0
            | Self::FACE_METADATA.0,
    );

    #[inline]
    pub const fn contains(self, other: Self) -> bool {
        (self.0 & other.0) == other.0
    }

    #[inline]
    pub const fn intersects(self, other: Self) -> bool {
        (self.0 & other.0) != 0
    }

    #[inline]
    fn insert(&mut self, flags: Self) {
        self.0 |= flags.0;
    }

    #[inline]
    fn remove(&mut self, flags: Self) {
        self.0 &= !flags.0;
    }
}

impl std::ops::BitOr for MeshDirty {
    type Output = MeshDirty;

    #[inline]
    fn bitor(self, rhs: MeshDirty) -> MeshDirty {
        MeshDirty(self.0 | rhs.0)
    }
}

impl std::ops::BitOrAssign for MeshDirty {
    #[inline]
    fn bitor_assign(&mut self, rhs: MeshDirty) {
        self.0 |= rhs.0;
    }
}

#[derive(Default)]
pub struct SentMeshRevisions {
    vertex_count: u32,
    index_count: u32,
    positions: Option<u64>,
    normals: Option<u64>,
    uvs: Option<u64>,
    tangents: Option<u64>,
    indices: Option<u64>,
    topology: Option<u32>,
}

#[derive(Debug)]
pub struct Mesh {
    positions: Vec<Vec3A>,
    normals: Vec<Vec3A>,
    uvs: Vec<Vec2>,
    tangents: Vec<Vec3A>,
    indices: Vec<u32>,

    loops: Vec<u32>,
    face_counts: Vec<u32>,
    triangle_face_id: Vec<u32>,
    face_ids: Vec<u32>,

    topology: RefCell<Option<Topology>>,
    topology_version: u32,
    pub geom_version: u32,

    positions_revision: u64,
    normals_revision: u64,
    uvs_revision: u64,
    tangents_revision: u64,
    indices_revision: u64,

    dirty_mask: MeshDirty,
}

#[allow(dead_code)]
impl Mesh {
    pub fn new() -> Self {
        Self {
            positions: Vec::new(),
            normals: Vec::new(),
            uvs: Vec::new(),
            tangents: Vec::new(),
            indices: Vec::new(),
            loops: Vec::new(),
            face_counts: Vec::new(),
            triangle_face_id: Vec::new(),
            face_ids: Vec::new(),
            topology: RefCell::new(None),
            topology_version: 0,
            geom_version: 0,
            positions_revision: 0,
            normals_revision: 0,
            uvs_revision: 0,
            tangents_revision: 0,
            indices_revision: 0,
            dirty_mask: MeshDirty::NONE,
        }
    }

    pub fn positions(&self) -> &[Vec3A] {
        &self.positions
    }

    pub fn normals(&self) -> &[Vec3A] {
        &self.normals
    }

    pub fn uvs(&self) -> &[Vec2] {
        &self.uvs
    }

    pub fn tangents(&self) -> &[Vec3A] {
        &self.tangents
    }

    pub fn indices(&self) -> &[u32] {
        &self.indices
    }

    pub fn loops(&self) -> &[u32] {
        &self.loops
    }

    pub fn face_counts(&self) -> &[u32] {
        &self.face_counts
    }

    pub fn triangle_face_id(&self) -> &[u32] {
        &self.triangle_face_id
    }

    pub fn face_ids(&self) -> &[u32] {
        &self.face_ids
    }

    pub fn with_topology<R>(&self, f: impl FnOnce(&Topology) -> R) -> R {
        if self.topology.borrow().is_none() {
            *self.topology.borrow_mut() = Some(Topology::from_mesh(self));
        }
        f(&*Ref::map(self.topology.borrow(), |o| o.as_ref().unwrap()))
    }

    pub fn topology_version(&self) -> u32 {
        self.topology_version
    }

    pub fn positions_revision(&self) -> u64 {
        self.positions_revision
    }

    pub fn normals_revision(&self) -> u64 {
        self.normals_revision
    }

    pub fn uvs_revision(&self) -> u64 {
        self.uvs_revision
    }

    pub fn tangents_revision(&self) -> u64 {
        self.tangents_revision
    }

    pub fn indices_revision(&self) -> u64 {
        self.indices_revision
    }

    pub fn positions_mut(&mut self) -> &mut Vec<Vec3A> {
        self.positions_revision = self.positions_revision.wrapping_add(1);
        self.mark_normals_dirty();
        &mut self.positions
    }

    pub fn normals_mut(&mut self) -> &mut Vec<Vec3A> {
        self.normals_revision = self.normals_revision.wrapping_add(1);
        self.mark_normals_dirty();
        &mut self.normals
    }

    pub fn uvs_mut(&mut self) -> &mut Vec<Vec2> {
        self.uvs_revision = self.uvs_revision.wrapping_add(1);
        self.mark_uvs_dirty();
        &mut self.uvs
    }

    pub fn tangents_mut(&mut self) -> &mut Vec<Vec3A> {
        self.tangents_revision = self.tangents_revision.wrapping_add(1);
        self.mark_tangents_dirty();
        &mut self.tangents
    }

    pub fn indices_mut(&mut self) -> &mut Vec<u32> {
        self.indices_revision = self.indices_revision.wrapping_add(1);
        self.mark_indices_dirty();
        &mut self.indices
    }

    pub fn loops_mut(&mut self) -> &mut Vec<u32> {
        self.mark_topology_dirty();
        &mut self.loops
    }

    pub fn face_counts_mut(&mut self) -> &mut Vec<u32> {
        self.mark_topology_dirty();
        &mut self.face_counts
    }

    pub fn triangle_face_id_mut(&mut self) -> &mut Vec<u32> {
        &mut self.triangle_face_id
    }

    pub fn face_ids_mut(&mut self) -> &mut Vec<u32> {
        &mut self.face_ids
    }

    pub fn topology_mut(&mut self) -> &mut Topology {
        if self.topology.borrow().is_none() {
            *self.topology.get_mut() = Some(Topology::from_mesh(self));
        }
        self.topology.get_mut().as_mut().unwrap()
    }

    pub fn with_topology_mut<R>(&self, f: impl FnOnce(&mut Topology) -> R) -> R {
        if self.topology.borrow().is_none() {
            *self.topology.borrow_mut() = Some(Topology::from_mesh(self));
        }
        f(&mut *RefMut::map(self.topology.borrow_mut(), |o| {
            o.as_mut().unwrap()
        }))
    }

    pub fn mark_positions_dirty(&mut self) {
        self.dirty_mask
            .insert(MeshDirty::POSITIONS | MeshDirty::NORMALS | MeshDirty::TANGENTS);

        if let Some(topology) = self.topology.get_mut().as_mut() {
            topology.invalidate_geometry_caches();
        }
    }

    pub fn mark_normals_dirty(&mut self) {
        self.dirty_mask.insert(MeshDirty::NORMALS);
        self.dirty_mask.insert(MeshDirty::TANGENTS);
    }

    pub fn mark_uvs_dirty(&mut self) {
        self.dirty_mask.insert(MeshDirty::UVS);
        self.dirty_mask.insert(MeshDirty::TANGENTS);
    }

    pub fn mark_tangents_dirty(&mut self) {
        self.dirty_mask.insert(MeshDirty::TANGENTS);
    }

    pub fn mark_indices_dirty(&mut self) {
        self.dirty_mask.insert(MeshDirty::INDICES);
        self.dirty_mask.insert(MeshDirty::TANGENTS);
    }

    pub fn mark_topology_dirty(&mut self) {
        self.dirty_mask.insert(
            MeshDirty::TOPOLOGY
                | MeshDirty::FACE_METADATA
                | MeshDirty::INDICES
                | MeshDirty::NORMALS
                | MeshDirty::TANGENTS,
        );

        self.topology_version = self.topology_version.wrapping_add(1);

        *self.topology.get_mut() = None;

        self.triangle_face_id.clear();
        self.face_ids.clear();
    }

    pub fn ensure_indices(&mut self) {
        if !self.dirty_mask.contains(MeshDirty::INDICES) {
            return;
        }

        self.indices = self.triangulate_loops();
        self.indices_revision = self.indices_revision.wrapping_add(1);

        self.dirty_mask.remove(MeshDirty::INDICES);
    }

    pub fn ensure_normals(&mut self) {
        if !self.dirty_mask.contains(MeshDirty::NORMALS) {
            return;
        }

        self.ensure_topology_geometry();

        let normals = self
            .topology
            .get_mut()
            .as_mut()
            .and_then(|topology| topology.vertex_normals().map(|normals| normals.to_vec()));

        if let Some(normals) = normals {
            if normals.len() == self.positions.len() {
                self.normals = normals;
                self.normals_revision = self.normals_revision.wrapping_add(1);
                self.dirty_mask.remove(MeshDirty::NORMALS);
                return;
            }
        }

        self.dirty_mask.remove(MeshDirty::NORMALS);
    }

    pub fn ensure_tangents(&mut self) {
        if !self.dirty_mask.contains(MeshDirty::TANGENTS) {
            return;
        }

        self.ensure_indices();
        self.ensure_normals();

        self.rebuild_tangents();

        self.tangents_revision = self.tangents_revision.wrapping_add(1);
        self.dirty_mask.remove(MeshDirty::TANGENTS);
    }

    pub fn ensure_face_metadata(&mut self) {
        if !self.dirty_mask.intersects(MeshDirty::FACE_METADATA) {
            return;
        }

        self.rebuild_face_metadata();

        self.dirty_mask.remove(MeshDirty::FACE_METADATA);
    }

    pub fn ensure_topology(&mut self) {
        if self.topology.borrow().is_none() {
            *self.topology.get_mut() = Some(Topology::from_mesh(self));

            if let Some(topology) = self.topology.get_mut().as_mut() {
                topology.ensure_topology_caches();
            }
        }

        self.dirty_mask.remove(MeshDirty::TOPOLOGY);
    }

    pub fn ensure_topology_geometry(&mut self) {
        self.ensure_topology();

        if let Some(topology) = self.topology.get_mut().as_mut() {
            topology.ensure_geom_caches(&self.positions);
        }
    }

    pub fn copy_from(&mut self, other: &Mesh) {
        self.positions = other.positions.clone();
        self.normals = other.normals.clone();
        self.uvs = other.uvs.clone();
        self.tangents = other.tangents.clone();
        self.indices = other.indices.clone();
        self.loops = other.loops.clone();
        self.face_counts = other.face_counts.clone();
        self.triangle_face_id = other.triangle_face_id.clone();
        self.face_ids = other.face_ids.clone();

        self.topology_version = other.topology_version;
        self.geom_version = other.geom_version;

        self.positions_revision = other.positions_revision;
        self.normals_revision = other.normals_revision;
        self.uvs_revision = other.uvs_revision;
        self.tangents_revision = other.tangents_revision;
        self.indices_revision = other.indices_revision;

        *self.topology.get_mut() = None;

        // Preserve the source mesh's CPU validity state.
        self.dirty_mask = other.dirty_mask;
    }

    /// Runs every derived-data build the renderer and overlay need, on the
    /// authoritative mesh, so revisions bump exactly once.
    pub fn prepare_for_upload(&mut self) {
        self.ensure_indices();
        self.ensure_normals();
        self.ensure_tangents();
        self.ensure_face_metadata();
        self.ensure_topology();
    }

    /// Call after `prepare_for_upload`. Returns None when the mesh is empty or
    /// nothing changed since the last call for this handle.
    pub fn build_upload(
        &self,
        handle: MeshHandle,
        sent: &mut SentMeshRevisions,
    ) -> Option<MeshUpload> {
        let vertex_count = self.positions.len() as u32;
        let index_count = self.indices.len() as u32;

        if vertex_count == 0 || index_count == 0 {
            return None;
        }

        // Per-vertex buffers are all rewritten when the vertex count changes.
        let resized = vertex_count != sent.vertex_count;

        let vertex_attr = |revision: u64, last: Option<u64>, data: Vec<f32>| {
            (resized || last != Some(revision)).then_some(Versioned { revision, data })
        };

        let positions = vertex_attr(
            self.positions_revision,
            sent.positions,
            flat3(&self.positions),
        );
        let normals = vertex_attr(self.normals_revision, sent.normals, flat3(&self.normals));
        let tangents = vertex_attr(self.tangents_revision, sent.tangents, flat3(&self.tangents));
        let uvs = vertex_attr(
            self.uvs_revision,
            sent.uvs,
            self.flat_uvs(vertex_count as usize),
        );

        let indices = (index_count != sent.index_count
            || sent.indices != Some(self.indices_revision))
        .then(|| Versioned {
            revision: self.indices_revision,
            data: self.indices.clone(),
        });

        let overlay = (sent.topology != Some(self.topology_version)).then(|| {
            let (edge_pairs, edge_count, face_count, topo_vertex_count) = self.with_topology(|t| {
                (
                    t.edge_pairs().to_vec(),
                    (t.edge_pairs().len() / 2) as u32,
                    t.face_count() as u32,
                    t.vertex_count() as u32,
                )
            });

            OverlayCpuData {
                indices: self.triangulate_loops(),
                tri_face_ids: self.triangle_face_id.clone(),
                edge_pairs,
                vertex_count: topo_vertex_count,
                edge_count,
                face_count,
                topology_version: self.topology_version,
            }
        });

        *sent = SentMeshRevisions {
            vertex_count,
            index_count,
            positions: Some(self.positions_revision),
            normals: Some(self.normals_revision),
            uvs: Some(self.uvs_revision),
            tangents: Some(self.tangents_revision),
            indices: Some(self.indices_revision),
            topology: Some(self.topology_version),
        };

        Some(MeshUpload {
            handle,
            vertex_count,
            index_count,
            positions,
            normals,
            uvs,
            tangents,
            indices,
            overlay,
        })
    }

    fn flat_uvs(&self, vertex_count: usize) -> Vec<f32> {
        if self.uvs.len() == vertex_count {
            self.uvs.iter().flat_map(|uv| [uv.x, uv.y]).collect()
        } else {
            vec![0.0; vertex_count * 2]
        }
    }

    pub fn set_geometry(
        &mut self,
        positions: Vec<Vec3A>,
        normals: Vec<Vec3A>,
        uvs: Vec<Vec2>,
        loops: Vec<u32>,
        face_counts: Vec<u32>,
    ) {
        self.positions = positions;
        self.normals = normals;
        self.uvs = uvs;

        self.positions_revision = self.positions_revision.wrapping_add(1);
        self.normals_revision = self.normals_revision.wrapping_add(1);
        self.uvs_revision = self.uvs_revision.wrapping_add(1);

        // These are derived from the new geometry/topology and must be rebuilt lazily.
        self.tangents.clear();
        self.indices.clear();
        self.triangle_face_id.clear();
        self.face_ids.clear();

        self.loops = loops;
        self.face_counts = face_counts;

        // Topology mutation invalidates topology-dependent derived data:
        // indices, normals, tangents, topology itself.
        self.mark_topology_dirty();

        self.dirty_mask
            .remove(MeshDirty::POSITIONS | MeshDirty::NORMALS | MeshDirty::UVS);
    }

    pub fn triangulate_loops(&self) -> Vec<u32> {
        let mut triangles = Vec::new();
        let mut offset = 0usize;
        for &count in &self.face_counts {
            let n = count as usize;
            if n >= 3 {
                let v0 = self.loops[offset];
                for i in 1..(n - 1) {
                    triangles.extend_from_slice(&[
                        v0,
                        self.loops[offset + i],
                        self.loops[offset + i + 1],
                    ]);
                }
            }
            offset += n;
        }
        triangles
    }

    /// Rebuild per-vertex tangent vectors from positions, normals,
    /// UVs and triangle indices.
    ///
    /// This generates a 3-component tangent because the current
    /// MaterialX vertex ABI consumes:
    ///
    ///     @location(2) i_tangent: vec3<f32>
    ///
    /// The tangent is orthogonalized against the vertex normal.
    /// Degenerate UV triangles and invalid input receive a stable
    /// fallback tangent derived from the normal.
    pub fn rebuild_tangents(&mut self) {
        let vertex_count = self.positions.len();

        if vertex_count == 0 {
            self.tangents.clear();
            return;
        }

        if self.normals.len() != vertex_count || self.uvs.len() != vertex_count {
            self.tangents = self.fallback_tangents();

            return;
        }

        let indices = if self.indices.is_empty() {
            self.triangulate_loops()
        } else {
            self.indices.clone()
        };

        if indices.len() < 3 {
            self.tangents = self.fallback_tangents();

            return;
        }

        let mut accum = vec![Vec3A::ZERO; vertex_count];

        for triangle in indices.chunks_exact(3) {
            let i0 = triangle[0] as usize;
            let i1 = triangle[1] as usize;
            let i2 = triangle[2] as usize;

            if i0 >= vertex_count || i1 >= vertex_count || i2 >= vertex_count {
                continue;
            }

            let p0 = self.positions[i0];
            let p1 = self.positions[i1];
            let p2 = self.positions[i2];

            let uv0 = self.uvs[i0];
            let uv1 = self.uvs[i1];
            let uv2 = self.uvs[i2];

            let edge1 = p1 - p0;
            let edge2 = p2 - p0;

            let duv1 = uv1 - uv0;
            let duv2 = uv2 - uv0;

            let determinant = duv1.x * duv2.y - duv1.y * duv2.x;

            // Degenerate UV mapping: tangent direction cannot be
            // derived from UVs, so skip this triangle.
            if determinant.abs() < 1e-8 {
                continue;
            }

            let inv_det = 1.0 / determinant;

            let tangent = (edge1 * duv2.y - edge2 * duv1.y) * inv_det;

            accum[i0] += tangent;
            accum[i1] += tangent;
            accum[i2] += tangent;
        }

        let mut tangents = vec![Vec3A::ZERO; vertex_count];

        for i in 0..vertex_count {
            let normal = self.normals[i];

            let tangent = accum[i];

            let projected = tangent - normal * tangent.dot(normal);

            let len = projected.length();

            tangents[i] = if len > 1e-8 {
                projected / len
            } else {
                fallback_tangent(normal)
            };
        }

        self.tangents = tangents;
    }

    fn fallback_tangents(&self) -> Vec<Vec3A> {
        self.normals
            .iter()
            .map(|&normal| fallback_tangent(normal))
            .collect()
    }

    fn rebuild_face_metadata(&mut self) {
        self.triangle_face_id.clear();
        self.face_ids.clear();
        for (fi, &count) in self.face_counts.iter().enumerate() {
            self.face_ids.push(fi as u32);
            for _ in 0..(count as usize).saturating_sub(2) {
                self.triangle_face_id.push(fi as u32);
            }
        }
    }
}

fn fallback_tangent(normal: Vec3A) -> Vec3A {
    let n = if normal.length_squared() > 1e-12 {
        normal.normalize()
    } else {
        Vec3A::Y
    };

    let reference = if n.y.abs() < 0.999 {
        Vec3A::Y
    } else {
        Vec3A::X
    };

    let tangent = reference.cross(n);

    if tangent.length_squared() > 1e-12 {
        tangent.normalize()
    } else {
        Vec3A::Z
    }
}

impl Default for Mesh {
    fn default() -> Self {
        Self::new()
    }
}

impl Clone for Mesh {
    fn clone(&self) -> Self {
        Self {
            positions: self.positions.clone(),
            normals: self.normals.clone(),
            uvs: self.uvs.clone(),
            tangents: self.tangents.clone(),
            indices: self.indices.clone(),
            loops: self.loops.clone(),
            face_counts: self.face_counts.clone(),
            topology: RefCell::new(None),
            triangle_face_id: Vec::new(),
            face_ids: Vec::new(),
            geom_version: self.geom_version,
            topology_version: self.topology_version,
            positions_revision: self.positions_revision,
            normals_revision: self.normals_revision,
            uvs_revision: self.uvs_revision,
            tangents_revision: self.tangents_revision,
            indices_revision: self.indices_revision,
            dirty_mask: MeshDirty::ALL,
        }
    }
}

fn flat3(values: &[Vec3A]) -> Vec<f32> {
    values.iter().flat_map(|v| [v.x, v.y, v.z]).collect()
}
