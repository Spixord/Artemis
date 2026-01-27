use crate::core::nodes::types::OpCode;

pub struct GpuContext {
    pub(crate) device: wgpu::Device,
    pub(crate) queue: wgpu::Queue,
    pub(crate) register_layout: wgpu::BindGroupLayout,
    pub(crate) geometry_layout: wgpu::BindGroupLayout,
    pub(crate) pipeline_cache: std::collections::HashMap<OpCode, wgpu::ComputePipeline>,
}