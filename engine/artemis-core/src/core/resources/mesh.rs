use crate::core::resources::topology::Topology;
use glam::{Vec2, Vec3A};
use std::cell::{Ref, RefCell, RefMut};

#[derive(Debug)]
pub struct Mesh {
    positions: Vec<Vec3A>,
    normals: Vec<Vec3A>,
    uvs: Vec<Vec2>,
    indices: Vec<u32>,

    loops: Vec<u32>,
    face_counts: Vec<u32>,
    triangle_face_id: Vec<u32>,
    face_ids: Vec<u32>,

    topology: RefCell<Option<Topology>>,
    topology_version: u32,
    pub geom_version: u32,

    dirty: bool,
}

#[allow(dead_code)]
impl Mesh {
    pub fn new() -> Self {
        Self {
            positions: Vec::new(),
            normals: Vec::new(),
            uvs: Vec::new(),
            indices: Vec::new(),
            loops: Vec::new(),
            face_counts: Vec::new(),
            triangle_face_id: Vec::new(),
            face_ids: Vec::new(),
            topology: RefCell::new(None),
            topology_version: 0,
            geom_version: 0,
            dirty: false,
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

    pub fn positions_mut(&mut self) -> &mut Vec<Vec3A> {
        self.mark_dirty();
        &mut self.positions
    }

    pub fn normals_mut(&mut self) -> &mut Vec<Vec3A> {
        self.mark_dirty();
        &mut self.normals
    }

    pub fn uvs_mut(&mut self) -> &mut Vec<Vec2> {
        self.mark_dirty();
        &mut self.uvs
    }

    pub fn indices_mut(&mut self) -> &mut Vec<u32> {
        self.mark_dirty();
        &mut self.indices
    }

    pub fn loops_mut(&mut self) -> &mut Vec<u32> {
        self.mark_dirty();
        &mut self.loops
    }

    pub fn face_counts_mut(&mut self) -> &mut Vec<u32> {
        self.mark_dirty();
        &mut self.face_counts
    }

    pub fn triangle_face_id_mut(&mut self) -> &mut Vec<u32> {
        self.mark_dirty();
        &mut self.triangle_face_id
    }

    pub fn face_ids_mut(&mut self) -> &mut Vec<u32> {
        self.mark_dirty();
        &mut self.face_ids
    }

    pub fn topology_version(&self) -> u32 {
        self.topology_version
    }

    pub fn dirty(&self) -> bool {
        self.dirty
    }

    pub fn mark_dirty(&mut self) {
        self.dirty = true;
        self.topology_version = self.topology_version.wrapping_add(1);
        *self.topology.get_mut() = None;
        self.triangle_face_id.clear();
        self.face_ids.clear();
    }

    pub fn mark_positions_dirty(&mut self) {
        self.dirty = true;
    }

    pub fn mark_clean(&mut self) {
        self.dirty = false;
    }

    pub fn topology_mut(&mut self) -> &mut Topology {
        if self.topology.borrow().is_none() {
            *self.topology.get_mut() = Some(Topology::from_mesh(self));
        }
        self.topology.get_mut().as_mut().unwrap()
    }

    pub fn with_topology<R>(&self, f: impl FnOnce(&Topology) -> R) -> R {
        if self.topology.borrow().is_none() {
            *self.topology.borrow_mut() = Some(Topology::from_mesh(self));
        }
        f(&*Ref::map(self.topology.borrow(), |o| o.as_ref().unwrap()))
    }

    pub fn with_topology_mut<R>(&self, f: impl FnOnce(&mut Topology) -> R) -> R {
        if self.topology.borrow().is_none() {
            *self.topology.borrow_mut() = Some(Topology::from_mesh(self));
        }
        f(&mut *RefMut::map(self.topology.borrow_mut(), |o| {
            o.as_mut().unwrap()
        }))
    }

    pub fn ensure_topology_and_caches(&mut self) {
        if self.topology.borrow().is_none() {
            *self.topology.get_mut() = Some(Topology::from_mesh(self));
        }

        self.indices = self.triangulate_loops();

        self.rebuild_face_metadata();

        if let Some(t) = self.topology.get_mut().as_mut() {
            t.ensure_topology_caches();
        }

        self.mark_clean();
    }

    pub fn copy_from(&mut self, other: &Mesh) {
        self.positions = other.positions.clone();
        self.normals = other.normals.clone();
        self.uvs = other.uvs.clone();
        self.indices = other.indices.clone();
        self.loops = other.loops.clone();
        self.face_counts = other.face_counts.clone();
        self.triangle_face_id = other.triangle_face_id.clone();
        self.face_ids = other.face_ids.clone();

        self.topology_version = other.topology_version;
        self.geom_version = other.geom_version;
        self.dirty = other.dirty;

        *self.topology.get_mut() = None;
    }

    pub fn replace_geometry(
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
        self.loops = loops;
        self.face_counts = face_counts;

        self.indices = self.triangulate_loops();
        self.mark_dirty();
    }

    pub fn rebuild_derived(&mut self) {
        self.indices = self.triangulate_loops();
        self.rebuild_face_metadata();

        if self.topology.borrow().is_none() {
            *self.topology.get_mut() = Some(Topology::from_mesh(self));
        }
        if let Some(t) = self.topology.get_mut().as_mut() {
            t.ensure_topology_caches();
            t.ensure_geom_caches(&self.positions);
        }

        self.mark_clean();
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

    pub fn positions_update_mut(&mut self) -> &mut Vec<Vec3A> {
        self.dirty = true;
        // Topology intentionally not cleared; structure didn't change
        &mut self.positions
    }

    pub fn triangulated_indices(&self) -> Vec<u32> {
        if self.indices.is_empty() && !self.face_counts.is_empty() {
            self.triangulate_loops()
        } else {
            self.indices.clone()
        }
    }

    pub fn flat_normals(&self) -> Vec<Vec3A> {
        let mut out = vec![Vec3A::ZERO; self.positions.len()];

        self.with_topology_mut(|topo| {
            topo.ensure_topology_caches();
            topo.ensure_geom_caches(&self.positions);

            if let Some(face_normals) = topo.face_normals() {
                let mut offset = 0usize;
                for (fi, &count) in self.face_counts.iter().enumerate() {
                    let n = count as usize;
                    let fn_ = face_normals.get(fi).copied().unwrap_or(Vec3A::Y);
                    for i in 0..n {
                        let vid = self.loops[offset + i] as usize;
                        if let Some(slot) = out.get_mut(vid) {
                            *slot = fn_;
                        }
                    }
                    offset += n;
                }
            }
        });

        out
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
            indices: self.indices.clone(),
            loops: self.loops.clone(),
            face_counts: self.face_counts.clone(),
            topology: RefCell::new(None),
            triangle_face_id: Vec::new(),
            face_ids: Vec::new(),
            geom_version: self.geom_version,
            topology_version: self.topology_version,
            dirty: true,
        }
    }
}
