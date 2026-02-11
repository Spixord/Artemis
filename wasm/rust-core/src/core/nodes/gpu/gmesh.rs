use web_sys::{GpuBindGroup, GpuBuffer};

pub struct GMesh {
    pub position_buffer: Option<GpuBuffer>,
    pub normal_buffer: Option<GpuBuffer>,
    pub uv_buffer: Option<GpuBuffer>,
    pub bind_group: Option<GpuBindGroup>,
    pub vertex_count: u32,
}

impl GMesh {
    pub fn new() -> Self {
        Self {
            position_buffer: None,
            normal_buffer: None,
            uv_buffer: None,
            bind_group: None,
            vertex_count: 0,
        }
    }

    pub fn set_buffers(
        &mut self,
        pos: Option<GpuBuffer>,
        norm: Option<GpuBuffer>,
        uv: Option<GpuBuffer>,
    ) {
        self.position_buffer = pos;
        self.normal_buffer = norm;
        self.uv_buffer = uv;
    }

    pub fn destroy(&mut self) {
        self.position_buffer = None;
        self.normal_buffer = None;
        self.uv_buffer = None;
        self.bind_group = None;
        self.vertex_count = 0;
    }
}
