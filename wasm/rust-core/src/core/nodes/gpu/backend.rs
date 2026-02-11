use crate::core::nodes::gpu::gmesh::GMesh;
use crate::core::nodes::gpu::registry::{snapshot_shader_defs, ShaderLayoutType};
use crate::core::nodes::types::OpCode;
use crate::core::resources::pools::MeshHandle;
use js_sys::Array;
use std::collections::HashMap;
use web_sys::{
    gpu_shader_stage, GpuBindGroupDescriptor, GpuBindGroupEntry, GpuBindGroupLayout,
    GpuBindGroupLayoutDescriptor, GpuBindGroupLayoutEntry, GpuBuffer, GpuBufferBinding,
    GpuBufferBindingLayout, GpuBufferBindingType, GpuBufferDescriptor,
    GpuCommandBufferDescriptor, GpuCommandEncoderDescriptor, GpuComputePassDescriptor,
    GpuComputePipeline, GpuComputePipelineDescriptor, GpuDevice, GpuPipelineLayoutDescriptor,
    GpuProgrammableStage, GpuQueue, GpuShaderModuleDescriptor,
};

const GPU_BUFFER_USAGE_MAP_READ: u32 = 1;
const GPU_BUFFER_USAGE_MAP_WRITE: u32 = 2;
const GPU_BUFFER_USAGE_COPY_SRC: u32 = 4;
const GPU_BUFFER_USAGE_COPY_DST: u32 = 8;
const GPU_BUFFER_USAGE_INDEX: u32 = 16;
const GPU_BUFFER_USAGE_VERTEX: u32 = 32;
const GPU_BUFFER_USAGE_UNIFORM: u32 = 64;
const GPU_BUFFER_USAGE_STORAGE: u32 = 128;
const GPU_BUFFER_USAGE_INDIRECT: u32 = 256;
const GPU_BUFFER_USAGE_QUERY_RESOLVE: u32 = 512;

pub struct GpuContext {
    device: GpuDevice,
    queue: GpuQueue,
    geometry_layout: GpuBindGroupLayout,
    pipeline_cache: HashMap<OpCode, GpuComputePipeline>,
    gpu_meshes: Vec<Option<GMesh>>,
    param_buffer: GpuBuffer,
}

impl GpuContext {
    pub fn new(device: GpuDevice, queue: GpuQueue) -> Self {
        let geometry_layout = Self::create_geometry_layout(&device);
        let pipeline_cache = Self::build_pipeline_cache(&device, &geometry_layout);

        // UNIFORM | COPY_DST = 64 | 8
        let param_buf_desc = GpuBufferDescriptor::new(256.0, 64 | 8);
        let param_buffer = device
            .create_buffer(&param_buf_desc)
            .expect("parameter buffer");

        Self {
            device,
            queue,
            geometry_layout,
            pipeline_cache,
            gpu_meshes: Vec::new(),
            param_buffer,
        }
    }

    fn create_geometry_layout(device: &GpuDevice) -> GpuBindGroupLayout {
        let entries = Array::new();

        // 0=Params (Uniform), 1=Pos, 2=Norm, 3=UV (Storage)
        for i in 0..4 {
            let entry = GpuBindGroupLayoutEntry::new(i, gpu_shader_stage::COMPUTE);
            let buffer_layout = GpuBufferBindingLayout::new();

            if i == 0 {
                buffer_layout.set_type(GpuBufferBindingType::Uniform);
            } else {
                buffer_layout.set_type(GpuBufferBindingType::Storage);
            }

            entry.set_buffer(&buffer_layout);
            entries.push(&entry);
        }

        let desc = GpuBindGroupLayoutDescriptor::new(&entries);
        desc.set_label("geometry_layout");

        device
            .create_bind_group_layout(&desc)
            .expect("failed to create bind group layout")
    }

    pub fn set_mesh_buffers(
        &mut self,
        handle: MeshHandle,
        pos: GpuBuffer,
        norm: GpuBuffer,
        uv: GpuBuffer,
        vertex_count: u32,
    ) {
        let idx = handle.0 as usize;
        if idx >= self.gpu_meshes.len() {
            self.gpu_meshes.resize_with(idx + 1, || None);
        }

        let gm = self.gpu_meshes[idx].get_or_insert_with(GMesh::new);
        gm.vertex_count = vertex_count;
        gm.position_buffer = Some(pos);
        gm.normal_buffer = Some(norm);
        gm.uv_buffer = Some(uv);

        // Pre-create BindGroup entries
        let entries = Array::new();
        let buffers = [
            &self.param_buffer,
            gm.position_buffer.as_ref().unwrap(),
            gm.normal_buffer.as_ref().unwrap(),
            gm.uv_buffer.as_ref().unwrap(),
        ];

        for (i, buf) in buffers.iter().enumerate() {
            let binding = GpuBufferBinding::new(buf);
            entries.push(&GpuBindGroupEntry::new(i as u32, &binding));
        }

        let bg_desc = GpuBindGroupDescriptor::new(&entries, &self.geometry_layout);
        gm.bind_group = Some(self.device.create_bind_group(&bg_desc));
    }

    fn build_pipeline_cache(
        device: &GpuDevice,
        geometry_layout: &GpuBindGroupLayout,
    ) -> HashMap<OpCode, GpuComputePipeline> {
        let shader_defs = snapshot_shader_defs();
        let mut cache = HashMap::new();

        let layouts = Array::new();
        layouts.push(geometry_layout);
        let pl_desc = GpuPipelineLayoutDescriptor::new(&layouts);
        let pipeline_layout = device.create_pipeline_layout(&pl_desc);

        for (opcode, def) in shader_defs {
            if def.layout != ShaderLayoutType::Geometry {
                continue;
            }

            let sm_desc = GpuShaderModuleDescriptor::new(def.source);
            let module = device.create_shader_module(&sm_desc);
            let stage = GpuProgrammableStage::new(&module);
            stage.set_entry_point("main");

            let cp_desc = GpuComputePipelineDescriptor::new(&pipeline_layout, &stage);
            let pipeline = device.create_compute_pipeline(&cp_desc);
            cache.insert(opcode, pipeline);
        }
        cache
    }

    pub fn dispatch_geometry(&self, opcode: OpCode, params: &[u8], mesh_handle: MeshHandle) {
        let gm = match self
            .gpu_meshes
            .get(mesh_handle.0 as usize)
            .and_then(|o| o.as_ref())
        {
            Some(m) if m.bind_group.is_some() => m,
            _ => {
                web_sys::console::error_1(&"GMesh or BindGroup missing for dispatch".into());
                return;
            }
        };

        let array = js_sys::Uint8Array::from(params);
        self.queue
            .write_buffer_with_u32_and_u8_array(&self.param_buffer, 0, &array)
            .expect("failed to write buffer");

        let pipeline = self.pipeline_cache.get(&opcode).expect("Pipeline missing");

        let encoder = self
            .device
            .create_command_encoder_with_descriptor(&GpuCommandEncoderDescriptor::new());
        let pass = encoder.begin_compute_pass_with_descriptor(&GpuComputePassDescriptor::new());

        pass.set_pipeline(pipeline);
        pass.set_bind_group(0, gm.bind_group.as_ref());

        let workgroups = (gm.vertex_count + 63) / 64;
        pass.dispatch_workgroups(workgroups);

        pass.end();

        let command_buffer = encoder.finish_with_descriptor(&GpuCommandBufferDescriptor::new());
        self.queue.submit(&command_buffer);
    }
}
