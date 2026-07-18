use crate::core::resources::scene_object::MeshBatchRecord;
use bytemuck::{Pod, Zeroable};
use js_sys::Array;
use wasm_bindgen::JsValue;
use web_sys::{
    GpuBindGroupLayout, GpuBindGroupLayoutDescriptor, GpuBindGroupLayoutEntry, GpuBuffer,
    GpuBufferBindingLayout, GpuBufferBindingType, GpuBufferDescriptor, GpuDevice, GpuQueue,
    gpu_buffer_usage, gpu_shader_stage,
};

#[repr(C)]
#[derive(Clone, Copy, Pod, Zeroable)]
pub struct IndirectDrawIndexedArgs {
    pub index_count: u32,
    pub instance_count: u32,
    pub first_index: u32,
    pub base_vertex: i32,
    pub first_instance: u32,
}

pub struct IndirectState {
    pub args_buf: GpuBuffer,
    pub scene_layout: GpuBindGroupLayout,
    pub batch_count: u32,
}

impl IndirectState {
    pub fn new(device: &GpuDevice, max_batches: u32) -> Result<Self, JsValue> {
        let args_buf = device.create_buffer(&GpuBufferDescriptor::new(
            (size_of::<IndirectDrawIndexedArgs>() as f64) * max_batches as f64,
            gpu_buffer_usage::INDIRECT | gpu_buffer_usage::COPY_DST | gpu_buffer_usage::STORAGE,
        ))?;

        let entries = Array::new();
        let e =
            GpuBindGroupLayoutEntry::new(0, gpu_shader_stage::VERTEX | gpu_shader_stage::COMPUTE);
        let bl = GpuBufferBindingLayout::new();
        bl.set_type(GpuBufferBindingType::ReadOnlyStorage);
        e.set_buffer(&bl);
        entries.push(&e);

        let desc = GpuBindGroupLayoutDescriptor::new(&entries);
        desc.set_label("indirect_scene_layout");
        let scene_layout = device.create_bind_group_layout(&desc)?;

        Ok(Self {
            args_buf,
            scene_layout,
            batch_count: 0,
        })
    }

    pub fn upload_batches(&mut self, queue: &GpuQueue, batches: &[MeshBatchRecord]) {
        let mut args = Vec::with_capacity(batches.len());
        for b in batches {
            args.push(IndirectDrawIndexedArgs {
                index_count: b.index_count,
                instance_count: b.instance_count,
                first_index: b.first_index,
                base_vertex: b.base_vertex,
                first_instance: b.first_instance,
            });
        }

        let bytes = bytemuck::cast_slice(args.as_slice());
        let _ = queue.write_buffer_with_f64_and_u8_array(
            &self.args_buf,
            0.0,
            &js_sys::Uint8Array::from(bytes),
        );

        self.batch_count = batches.len() as u32;
    }
}
