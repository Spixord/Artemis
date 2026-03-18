use crate::core::topology::Topology;
use glam::{Vec2, Vec3A};
use std::cell::{Ref, RefCell, RefMut};
use wasm_bindgen::JsValue;

#[derive(Debug, Default)]
pub struct GeomCache {
    pub positions: Vec<Vec3A>,
    pub normals: Vec<Vec3A>,
    pub uvs: Vec<Vec2>,
    pub triangles: Vec<u32>,
    pub at_version: u32,
}

#[derive(Debug)]
pub struct Mesh {
    loops: Vec<u32>,
    face_counts: Vec<u32>,
    triangle_face_id: Vec<u32>,
    face_ids: Vec<u32>,

    topology: RefCell<Option<Topology>>,
    topology_version: u32,
    pub geom_version: u32,

    dirty: bool,

    geom_cache: RefCell<Option<GeomCache>>,
}

impl Mesh {
    pub fn new() -> Self {
        Self {
            loops: Vec::new(),
            face_counts: Vec::new(),
            triangle_face_id: Vec::new(),
            face_ids: Vec::new(),
            topology: RefCell::new(None),
            topology_version: 0,
            geom_version: 0,
            dirty: false,
            geom_cache: RefCell::new(None),
        }
    }

    pub fn loops(&self) -> &[u32] {
        &self.loops
    }

    pub fn loops_mut(&mut self) -> &mut Vec<u32> {
        self.mark_dirty();
        &mut self.loops
    }

    pub fn face_counts(&self) -> &[u32] {
        &self.face_counts
    }

    pub fn face_counts_mut(&mut self) -> &mut Vec<u32> {
        self.mark_dirty();
        &mut self.face_counts
    }

    pub fn triangle_face_id(&self) -> &[u32] {
        &self.triangle_face_id
    }

    pub fn triangle_face_id_mut(&mut self) -> &mut Vec<u32> {
        self.mark_dirty();
        &mut self.triangle_face_id
    }

    pub fn face_ids(&self) -> &[u32] {
        &self.face_ids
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

    pub fn notify_gpu_write(&mut self) {
        self.geom_version = self.geom_version.wrapping_add(1);
        *self.geom_cache.borrow_mut() = None;
    }

    pub fn mark_dirty(&mut self) {
        self.dirty = true;
        self.topology_version = self.topology_version.wrapping_add(1);
        *self.topology.get_mut() = None;
        self.triangle_face_id.clear();
        self.face_ids.clear();
    }

    pub fn mark_clean(&mut self) {
        self.dirty = false;
    }

    pub fn geom_cache_valid(&self) -> bool {
        self.geom_cache
            .borrow()
            .as_ref()
            .map_or(false, |c| c.at_version == self.geom_version)
    }

    pub fn set_geom_cache(
        &self,
        positions: Vec<Vec3A>,
        normals: Vec<Vec3A>,
        uvs: Vec<Vec2>,
        triangles: Vec<u32>,
    ) {
        *self.geom_cache.borrow_mut() = Some(GeomCache {
            positions,
            normals,
            uvs,
            triangles,
            at_version: self.geom_version,
        });
    }

    pub fn positions_cached(&self) -> Option<Ref<'_, Vec<Vec3A>>> {
        let b = self.geom_cache.borrow();
        if b.is_some() {
            Some(Ref::map(b, |c| &c.as_ref().unwrap().positions))
        } else {
            None
        }
    }

    pub fn triangles_cached(&self) -> Option<Ref<'_, Vec<u32>>> {
        let b = self.geom_cache.borrow();
        if b.is_some() {
            Some(Ref::map(b, |c| &c.as_ref().unwrap().triangles))
        } else {
            None
        }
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

        let triangles = self.triangulate_loops();
        if let Some(cache) = self.geom_cache.borrow_mut().as_mut() {
            cache.triangles = triangles;
        }

        self.rebuild_face_metadata();

        if let Some(t) = self.topology.get_mut().as_mut() {
            t.ensure_topology_caches();
        }

        if self.geom_cache_valid() {
            if let Some(cache) = self.geom_cache.borrow().as_ref() {
                if let Some(t) = self.topology.get_mut().as_mut() {
                    t.ensure_geom_caches(&cache.positions);
                }
            }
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
            loops: self.loops.clone(),
            face_counts: self.face_counts.clone(),
            topology: RefCell::new(None),
            triangle_face_id: Vec::new(),
            face_ids: Vec::new(),
            geom_version: self.geom_version,
            topology_version: self.topology_version,
            dirty: true,
            geom_cache: RefCell::new(None),
        }
    }
}
