use crate::core::topology::Topology;
use std::cell::{Ref, RefCell, RefMut};

#[derive(Debug)]
pub struct Mesh {
    positions: Vec<f32>,
    normals: Vec<f32>,
    uvs: Vec<f32>,
    triangles: Vec<u32>,

    loops: Vec<u32>,
    face_counts: Vec<u32>,

    topology: RefCell<Option<Topology>>,
    topology_version: u32,
    dirty: bool,

    edge_pairs: Vec<u32>,
    edge_faces: Vec<i32>,
    triangle_face_id: Vec<u32>,
    face_ids: Vec<u32>,
}

impl Mesh {
    pub fn new() -> Self {
        Self {
            positions: Vec::new(),
            normals: Vec::new(),
            uvs: Vec::new(),
            triangles: Vec::new(),
            loops: Vec::new(),
            face_counts: Vec::new(),
            topology: RefCell::new(None),
            topology_version: 0,
            dirty: false,
            edge_pairs: Vec::new(),
            edge_faces: Vec::new(),
            triangle_face_id: Vec::new(),
            face_ids: Vec::new(),
        }
    }

    pub fn positions(&self) -> &[f32] {
        &self.positions
    }

    pub fn positions_mut(&mut self) -> &mut Vec<f32> {
        self.mark_dirty();
        &mut self.positions
    }

    pub fn normals(&self) -> &[f32] {
        &self.normals
    }

    pub fn normals_mut(&mut self) -> &mut Vec<f32> {
        self.mark_dirty();
        &mut self.normals
    }

    pub fn uvs(&self) -> &[f32] {
        &self.uvs
    }

    pub fn uvs_mut(&mut self) -> &mut Vec<f32> {
        self.mark_dirty();
        &mut self.uvs
    }

    pub fn triangles(&self) -> &[u32] {
        &self.triangles
    }

    pub fn triangles_mut(&mut self) -> &mut Vec<u32> {
        self.mark_dirty();
        &mut self.triangles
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

    pub fn edge_pairs(&self) -> &[u32] {
        &self.edge_pairs
    }

    pub fn edge_pairs_mut(&mut self) -> &mut Vec<u32> {
        self.mark_dirty();
        &mut self.edge_pairs
    }

    pub fn edge_faces(&self) -> &[i32] {
        &self.edge_faces
    }

    pub fn edge_faces_mut(&mut self) -> &mut Vec<i32> {
        self.mark_dirty();
        &mut self.edge_faces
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

    pub fn dirty(&self) -> bool {
        self.dirty
    }

    pub fn vertex_count(&self) -> usize {
        self.positions.len() / 3
    }

    pub fn mark_dirty(&mut self) {
        self.dirty = true;
        self.topology_version = self.topology_version.wrapping_add(1);
        // drop cached topology
        *self.topology.get_mut() = None;
        self.clear_caches();
    }

    pub fn mark_clean(&mut self) {
        self.dirty = false;
    }

    fn clear_caches(&mut self) {
        self.edge_pairs.clear();
        self.edge_faces.clear();
        self.triangle_face_id.clear();
        self.face_ids.clear();
    }

    pub fn replace_geometry(
        &mut self,
        positions: Vec<f32>,
        normals: Vec<f32>,
        uvs: Vec<f32>,
        triangles: Vec<u32>,
        loops: Vec<u32>,
        face_counts: Vec<u32>,
    ) {
        self.positions = positions;
        self.normals = normals;
        self.uvs = uvs;
        self.triangles = triangles;
        self.loops = loops;
        self.face_counts = face_counts;

        self.mark_dirty();
    }

    /// Ensure topology exists and return an owning Ref to it.
    pub fn ensure_topology(&self) -> Ref<Topology> {
        // create if missing
        if self.topology.borrow().is_none() {
            {
                let mut opt = self.topology.borrow_mut();
                *opt = Some(Topology::from_mesh(self));
            }
        }
        Ref::map(self.topology.borrow(), |opt| opt.as_ref().unwrap())
    }

    /// Rebuild triangles from loops/face_counts using fan triangulation.
    pub fn rebuild_triangles_from_loops(&mut self) {
        self.triangles.clear();
        let mut loop_offset = 0usize;
        for &count in &self.face_counts {
            if count < 3 {
                loop_offset += count as usize;
                continue;
            }
            let v0 = self.loops[loop_offset];
            for i in 1..(count - 1) {
                let v1 = self.loops[loop_offset + i as usize];
                let v2 = self.loops[loop_offset + i as usize + 1];
                self.triangles.extend_from_slice(&[v0, v1, v2]);
            }
            loop_offset += count as usize;
        }
    }

    /// Ensure topology and all related caches are rebuilt.
    /// This mutates mesh-level caches and ensures triangles and triangle_face_id align.
    pub fn ensure_topology_and_caches(&mut self) {
        if self.topology.borrow().is_none() {
            *self.topology.get_mut() = Some(Topology::from_mesh(self));
        }

        self.rebuild_triangles_from_loops();

        self.rebuild_face_metadata();

        let need_uv_len = self.loops.len() * 2;
        if self.uvs.len() < need_uv_len {
            self.uvs.resize(need_uv_len, 0.0);
        }

        if let Some(t) = self.topology.get_mut().as_mut() {
            t.ensure_caches(&self.positions);

            let (pairs, faces) = t.compute_edge_pairs_and_faces();
            self.edge_pairs = pairs;
            self.edge_faces = faces;
        }

        self.dirty = false;
    }

    fn rebuild_face_metadata(&mut self) {
        self.triangle_face_id.clear();
        self.face_ids.clear();

        for (fi, &count) in self.face_counts.iter().enumerate() {
            let k = count as usize;

            self.face_ids.push(fi as u32);

            // For each triangle generated from this face, add the face index
            if k >= 3 {
                let num_tris = k - 2; // Fan triangulation creates n-2 triangles
                for _ in 0..num_tris {
                    self.triangle_face_id.push(fi as u32);
                }
            }
        }
    }

    /// Mutable access to topology when you already hold &mut self.
    /// Returns a plain &mut Topology to avoid RefCell borrow overhead.
    pub fn topology_mut(&mut self) -> &mut Topology {
        if self.topology.borrow().is_none() {
            *self.topology.get_mut() = Some(Topology::from_mesh(self));
        }
        self.topology.get_mut().as_mut().unwrap()
    }

    pub fn topology_version(&self) -> u32 {
        self.topology_version
    }

    /// Scoped read access using a closure. Borrow lasts only for the closure call.
    pub fn with_topology<R>(&self, f: impl FnOnce(&Topology) -> R) -> R {
        if self.topology.borrow().is_none() {
            let mut opt = self.topology.borrow_mut();
            *opt = Some(Topology::from_mesh(self));
        }
        let topo_ref = Ref::map(self.topology.borrow(), |opt| opt.as_ref().unwrap());
        f(&*topo_ref)
    }

    pub fn with_topology_mut<R>(&self, f: impl FnOnce(&mut Topology) -> R) -> R {
        if self.topology.borrow().is_none() {
            let mut opt = self.topology.borrow_mut();
            *opt = Some(Topology::from_mesh(self));
        }
        let mut topo_ref = RefMut::map(self.topology.borrow_mut(), |opt| opt.as_mut().unwrap());
        f(&mut *topo_ref)
    }

    // Safe pointer access for FFI
    pub fn topology_ptr<T, F>(&mut self, getter: F) -> Option<*const T>
    where
        F: FnOnce(&Topology) -> Option<&Vec<T>>,
    {
        self.ensure_topology_and_caches();
        self.topology
            .borrow()
            .as_ref()
            .and_then(|t| getter(t).map(|v| v.as_ptr()))
    }

    pub fn topology_len<T, F>(&mut self, getter: F) -> usize
    where
        F: FnOnce(&Topology) -> Option<&Vec<T>>,
    {
        self.ensure_topology_and_caches();
        self.topology
            .borrow()
            .as_ref()
            .and_then(|t| getter(t).map(|v| v.len()))
            .unwrap_or(0)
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
            loops: self.loops.clone(),
            face_counts: self.face_counts.clone(),
            triangles: self.triangles.clone(),
            normals: self.normals.clone(),
            uvs: self.uvs.clone(),
            topology: RefCell::new(None), // Don't clone topology - will rebuild if needed
            topology_version: self.topology_version,
            dirty: true, // Mark as dirty so topology rebuilds
            edge_pairs: Vec::new(),
            edge_faces: Vec::new(),
            triangle_face_id: Vec::new(),
            face_ids: Vec::new(),
        }
    }
}
