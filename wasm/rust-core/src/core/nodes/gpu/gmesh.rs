use glam::Vec3A;
use web_sys::{GpuBindGroup, GpuBuffer};

#[derive(Clone)]
pub struct Aabb {
    pub min: Vec3A,
    pub max: Vec3A,
}

pub struct GMesh {
    pub position_buffer: Option<GpuBuffer>,
    pub normal_buffer: Option<GpuBuffer>,
    pub uv_buffer: Option<GpuBuffer>,
    pub index_buffer: Option<GpuBuffer>,
    pub index_count: u32,
    pub bind_group: Option<GpuBindGroup>,
    pub vertex_count: u32,
    pub aabb: Option<Aabb>,
}

impl GMesh {
    pub fn new() -> Self {
        Self {
            position_buffer: None,
            normal_buffer: None,
            uv_buffer: None,
            index_buffer: None,
            index_count: 0,
            bind_group: None,
            vertex_count: 0,
            aabb: None,
        }
    }

    pub fn set_vertex_buffers(
        &mut self,
        pos: Option<GpuBuffer>,
        norm: Option<GpuBuffer>,
        uv: Option<GpuBuffer>,
        vertex_count: u32,
    ) {
        self.position_buffer = pos;
        self.normal_buffer = norm;
        self.uv_buffer = uv;
        self.vertex_count = vertex_count;
    }

    pub fn set_index_buffer(&mut self, index_buf: Option<GpuBuffer>, index_count: u32) {
        self.index_buffer = index_buf;
        self.index_count = index_count;
    }

    pub fn destroy(&mut self) {
        self.position_buffer = None;
        self.normal_buffer = None;
        self.uv_buffer = None;
        self.bind_group = None;
        self.vertex_count = 0;
    }
}
