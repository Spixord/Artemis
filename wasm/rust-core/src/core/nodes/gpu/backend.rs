use wgpu::util::DeviceExt;
pub(crate) use crate::core::nodes::gpu::types::GpuContext;
use crate::core::nodes::types::{Registers, OpCode};

impl GpuContext {
    pub async fn new(device: wgpu::Device, queue: wgpu::Queue) -> Self {
        let register_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Storage { read_only: false },
                        has_dynamic_offset: false,
                        min_binding_size: None
                    },
                    count: None,
                },
                // Add entries for vec3s, mat4s...
            ],
            label: Some("Register Layout"),
        });

        Self { device, queue, register_layout, geometry_layout, pipeline_cache: Default::default() }
    }

    pub fn dispatch_batch(&self, opcode: OpCode, range: std::ops::Range<u32>, regs: &mut Registers) {
        // 1. Upload Registers to GPU
        let f32_buffer = self.device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("f32 Registers"),
            contents: bytemuck::cast_slice(&regs.f32s),
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_SRC,
        });

        // 2. Create BindGroup
        let bind_group = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            layout: &self.bind_group_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: f32_buffer.as_entire_binding(),
                },
            ],
            label: None,
        });

        // 3. Dispatch
        let mut encoder = self.device.create_command_encoder(&wgpu::CommandEncoderDescriptor::default());
        {
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor::default());
            if let Some(pipeline) = self.pipeline_cache.get(&opcode) {
                pass.set_pipeline(pipeline);
                pass.set_bind_group(0, &bind_group, &[]);
                // Dispatch logic: one thread per op in range
                pass.dispatch_workgroups(range.len() as u32, 1, 1);
            }
        }

        self.queue.submit(Some(encoder.finish()));

        // 4. Map back (Readback) - In production, avoid stalling here!
        // Sync is handled separately for "Preview" mode.
    }
}