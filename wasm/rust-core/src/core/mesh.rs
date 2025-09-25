use crate::core::topology::Topology;

#[derive(Debug, Clone)]
pub struct Mesh {
    pub positions: Vec<f32>,
    pub loops: Vec<u32>,
    pub face_counts: Vec<u32>,
    pub triangles: Vec<u32>,
    pub normals: Vec<f32>,
    pub uvs: Vec<f32>,

    topology: Option<Topology>,
    pub topology_version: u32,
    dirty_topology: bool,
}

impl Mesh {
    pub fn new() -> Self {
        Self {
            positions: Vec::new(),
            loops: Vec::new(),
            face_counts: Vec::new(),
            triangles: Vec::new(),
            normals: Vec::new(),
            uvs: Vec::new(),
            topology: None,
            topology_version: 0,
            dirty_topology: false,
        }
    }

    pub fn vertex_count(&self) -> usize {
        self.positions.len() / 3
    }

    pub fn invalidate_topology(&mut self) {
        self.dirty_topology = true;
        self.topology_version = self.topology_version.wrapping_add(1);
    }

    pub fn ensure_topology(&mut self) -> &Topology {
        if self.dirty_topology || self.topology.is_none() {
            self.topology = Some(Topology::build_from_mesh(self));
            self.dirty_topology = false;
        }
        self.topology.as_ref().unwrap()
    }
}