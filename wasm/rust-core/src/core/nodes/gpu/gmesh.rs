use crate::core::mesh::Mesh;

pub struct GMesh {
    pub position_buffer: Option<wgpu::Buffer>,
    pub normal_buffer: Option<wgpu::Buffer>,
    pub uv_buffer: Option<wgpu::Buffer>,
    pub index_buffer: Option<wgpu::Buffer>,

    pub position_capacity: u64, // bytes
    pub normal_capacity: u64,
    pub uv_capacity: u64,
    pub index_capacity: u64,
    pub cpu_version_uploaded: u32,
}

impl GMesh {
    pub fn new() -> Self {
        Self {
            position_buffer: None,
            normal_buffer: None,
            uv_buffer: None,
            index_buffer: None,
            position_capacity: 0,
            normal_capacity: 0,
            uv_capacity: 0,
            index_capacity: 0,
            cpu_version_uploaded: 0,
        }
    }

    fn ensure_buffer(
        slot: &mut Option<wgpu::Buffer>,
        cap_field: &mut u64,
        device: &wgpu::Device,
        requested: u64,
        usage: wgpu::BufferUsages,
        label: &'static str,
    ) {
        if slot.is_none() || requested > *cap_field {
            let new_cap = next_capacity(requested);
            *slot = Some(device.create_buffer(&wgpu::BufferDescriptor {
                label: Some(label),
                size: new_cap,
                usage,
                mapped_at_creation: false,
            }));
            *cap_field = new_cap;
        }
    }

    pub fn ensure_buffers_for_mesh(&mut self, device: &wgpu::Device, mesh: &Mesh) {
        let vertex_bytes = (mesh.positions().len() * size_of::<f32>()) as u64;
        let normal_bytes = (mesh.normals().len() * size_of::<f32>()) as u64;
        let uv_bytes = (mesh.uvs().len() * size_of::<f32>()) as u64;
        let index_bytes = (mesh.triangles().len() * size_of::<u32>()) as u64;

        if vertex_bytes > 0 {
            Self::ensure_buffer(
                &mut self.position_buffer,
                &mut self.position_capacity,
                device,
                vertex_bytes,
                wgpu::BufferUsages::VERTEX
                    | wgpu::BufferUsages::STORAGE
                    | wgpu::BufferUsages::COPY_DST
                    | wgpu::BufferUsages::COPY_SRC,
                "GMesh::position_buffer",
            );
        }

        if normal_bytes > 0 {
            Self::ensure_buffer(
                &mut self.normal_buffer,
                &mut self.normal_capacity,
                device,
                normal_bytes,
                wgpu::BufferUsages::STORAGE
                    | wgpu::BufferUsages::COPY_DST
                    | wgpu::BufferUsages::COPY_SRC,
                "GMesh::normal_buffer",
            );
        }

        if uv_bytes > 0 {
            Self::ensure_buffer(
                &mut self.uv_buffer,
                &mut self.uv_capacity,
                device,
                uv_bytes,
                wgpu::BufferUsages::STORAGE
                    | wgpu::BufferUsages::COPY_DST
                    | wgpu::BufferUsages::COPY_SRC,
                "GMesh::uv_buffer",
            );
        }

        if index_bytes > 0 {
            Self::ensure_buffer(
                &mut self.index_buffer,
                &mut self.index_capacity,
                device,
                index_bytes,
                wgpu::BufferUsages::INDEX
                    | wgpu::BufferUsages::STORAGE
                    | wgpu::BufferUsages::COPY_DST
                    | wgpu::BufferUsages::COPY_SRC,
                "GMesh::index_buffer",
            );
        }
    }

    pub fn upload_from_mesh(&mut self, device: &wgpu::Device, queue: &wgpu::Queue, mesh: &Mesh) {
        self.ensure_buffers_for_mesh(device, mesh);

        if !mesh.positions().is_empty() {
            if let Some(buf) = &self.position_buffer {
                queue.write_buffer(buf, 0, bytemuck::cast_slice(&mesh.positions()));
            }
        }

        if !mesh.normals().is_empty() {
            if let Some(buf) = &self.normal_buffer {
                queue.write_buffer(buf, 0, bytemuck::cast_slice(&mesh.normals()));
            }
        }

        if !mesh.uvs().is_empty() {
            if let Some(buf) = &self.uv_buffer {
                queue.write_buffer(buf, 0, bytemuck::cast_slice(&mesh.uvs()));
            }
        }

        if !mesh.triangles().is_empty() {
            if let Some(buf) = &self.index_buffer {
                queue.write_buffer(buf, 0, bytemuck::cast_slice(&mesh.triangles()));
            }
        }
    }

    pub fn destroy(&mut self) {
        self.position_buffer = None;
        self.normal_buffer = None;
        self.uv_buffer = None;
        self.index_buffer = None;
        self.position_capacity = 0;
        self.normal_capacity = 0;
        self.uv_capacity = 0;
        self.index_capacity = 0;
        self.cpu_version_uploaded = 0;
    }
}

fn next_capacity(request: u64) -> u64 {
    // growth policy: allocate at least requested, but grow to reduce reallocs
    let mut cap = 64u64;
    while cap < request {
        cap = cap.saturating_mul(2);
    }
    cap
}
