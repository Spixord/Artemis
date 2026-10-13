use web_sys::{GpuBindGroup, GpuBuffer};

#[derive(Debug)]
pub struct GMesh {
    pub position_buffer: Option<GpuBuffer>,
    pub normal_buffer: Option<GpuBuffer>,
    pub uv_buffer: Option<GpuBuffer>,
    pub tangent_buffer: Option<GpuBuffer>,
    pub index_buffer: Option<GpuBuffer>,

    pub index_count: u32,
    pub vertex_count: u32,

    pub vertex_capacity: u32,
    pub index_capacity: u32,

    pub positions_revision: Option<u64>,
    pub normals_revision: Option<u64>,
    pub uvs_revision: Option<u64>,
    pub tangents_revision: Option<u64>,
    pub indices_revision: Option<u64>,

    pub bind_group: Option<GpuBindGroup>,
    pub bind_group_ro: Option<GpuBindGroup>,
}

#[allow(dead_code)]
impl GMesh {
    pub fn new() -> Self {
        Self {
            position_buffer: None,
            normal_buffer: None,
            uv_buffer: None,
            tangent_buffer: None,
            index_buffer: None,
            index_count: 0,
            vertex_count: 0,
            vertex_capacity: 0,
            index_capacity: 0,
            positions_revision: None,
            normals_revision: None,
            uvs_revision: None,
            tangents_revision: None,
            indices_revision: None,
            bind_group: None,
            bind_group_ro: None,
        }
    }

    pub fn set_vertex_buffers(
        &mut self,
        pos: Option<GpuBuffer>,
        norm: Option<GpuBuffer>,
        uv: Option<GpuBuffer>,
        tangent: Option<GpuBuffer>,
        vertex_count: u32,
    ) {
        self.position_buffer = pos;
        self.normal_buffer = norm;
        self.uv_buffer = uv;
        self.tangent_buffer = tangent;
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
        self.tangent_buffer = None;
        self.index_buffer = None;
        self.vertex_count = 0;
        self.index_count = 0;
        self.vertex_capacity = 0;
        self.index_capacity = 0;
        self.positions_revision = None;
        self.normals_revision = None;
        self.uvs_revision = None;
        self.tangents_revision = None;
        self.indices_revision = None;
        self.bind_group = None;
        self.bind_group_ro = None;
    }
}
