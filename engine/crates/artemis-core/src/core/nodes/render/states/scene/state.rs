use crate::core::nodes::render::states::scene::error::SceneError;
use crate::core::resources::scene_object::{MeshBatchRecord, SceneObjectRecord, SceneSnapshot};
use js_sys::Array;
use std::collections::HashMap;
use web_sys::{
    GpuBindGroup, GpuBindGroupDescriptor, GpuBindGroupEntry, GpuBindGroupLayout,
    GpuBindGroupLayoutDescriptor, GpuBindGroupLayoutEntry, GpuBuffer, GpuBufferBinding,
    GpuBufferBindingLayout, GpuBufferBindingType, GpuBufferDescriptor, GpuDevice, GpuQueue,
    gpu_buffer_usage, gpu_shader_stage,
};

pub const MODEL_MATRIX_BYTES: u32 = 64;

pub struct SceneState {
    pub object_buf: GpuBuffer,
    pub object_layout: GpuBindGroupLayout,
    pub object_bg: GpuBindGroup,

    pub transform_buf: GpuBuffer,
    pub transform_layout: GpuBindGroupLayout,
    pub transform_bg: GpuBindGroup,

    scene_snapshot: Option<SceneSnapshot>,

    pub object_index_by_id: HashMap<u32, u32>,
    pub batch_by_mesh_id: HashMap<u32, MeshBatchRecord>,
}

impl SceneState {
    pub fn new(
        device: &GpuDevice,
        max_objects: u32,
        max_transforms: u32,
    ) -> Result<Self, SceneError> {
        let object_layout = {
            let entries = Array::new();
            let e = GpuBindGroupLayoutEntry::new(
                0,
                gpu_shader_stage::COMPUTE | gpu_shader_stage::VERTEX,
            );
            let bl = GpuBufferBindingLayout::new();
            bl.set_type(GpuBufferBindingType::ReadOnlyStorage);
            e.set_buffer(&bl);
            entries.push(&e);

            let desc = GpuBindGroupLayoutDescriptor::new(&entries);
            desc.set_label("scene_object_layout");
            device.create_bind_group_layout(&desc)?
        };

        let transform_layout = {
            let entries = Array::new();
            let e = GpuBindGroupLayoutEntry::new(
                0,
                gpu_shader_stage::COMPUTE | gpu_shader_stage::VERTEX,
            );
            let bl = GpuBufferBindingLayout::new();
            bl.set_type(GpuBufferBindingType::ReadOnlyStorage);
            e.set_buffer(&bl);
            entries.push(&e);

            let desc = GpuBindGroupLayoutDescriptor::new(&entries);
            desc.set_label("scene_transform_layout");
            device.create_bind_group_layout(&desc)?
        };

        let object_buf = device.create_buffer(&GpuBufferDescriptor::new(
            (size_of::<SceneObjectRecord>() as f64) * max_objects as f64,
            gpu_buffer_usage::STORAGE | gpu_buffer_usage::COPY_DST,
        ))?;

        let transform_buf = device.create_buffer(&GpuBufferDescriptor::new(
            (MODEL_MATRIX_BYTES as f64) * max_transforms as f64,
            gpu_buffer_usage::STORAGE | gpu_buffer_usage::COPY_DST,
        ))?;

        let object_binding = GpuBufferBinding::new(&object_buf);
        object_binding.set_size((size_of::<SceneObjectRecord>() as f64) * max_objects as f64);
        let object_entries = Array::new();
        object_entries.push(&GpuBindGroupEntry::new(0, &object_binding));
        let object_bg_desc = GpuBindGroupDescriptor::new(&object_entries, &object_layout);
        object_bg_desc.set_label("scene_object_bg");
        let object_bg = device.create_bind_group(&object_bg_desc);

        let transform_binding = GpuBufferBinding::new(&transform_buf);
        transform_binding.set_size((MODEL_MATRIX_BYTES as f64) * max_transforms as f64);
        let transform_entries = Array::new();
        transform_entries.push(&GpuBindGroupEntry::new(0, &transform_binding));
        let transform_bg_desc = GpuBindGroupDescriptor::new(&transform_entries, &transform_layout);
        transform_bg_desc.set_label("scene_transform_bg");
        let transform_bg = device.create_bind_group(&transform_bg_desc);

        Ok(Self {
            object_buf,
            object_layout,
            object_bg,
            transform_buf,
            transform_layout,
            transform_bg,
            scene_snapshot: None,
            object_index_by_id: HashMap::new(),
            batch_by_mesh_id: HashMap::new(),
        })
    }

    pub fn upload_snapshot(
        &mut self,
        queue: &GpuQueue,
        scene: SceneSnapshot,
    ) -> Result<(), SceneError> {
        let objects_bytes: &[u8] = bytemuck::cast_slice(scene.objects.as_slice());

        let transforms_bytes: &[u8] = bytemuck::cast_slice(scene.transforms.as_slice());

        if !objects_bytes.is_empty() {
            queue.write_buffer_with_f64_and_u8_array(
                &self.object_buf,
                0.0,
                &js_sys::Uint8Array::from(objects_bytes),
            )?;
        }

        if !transforms_bytes.is_empty() {
            queue.write_buffer_with_f64_and_u8_array(
                &self.transform_buf,
                0.0,
                &js_sys::Uint8Array::from(transforms_bytes),
            )?;
        }

        // Commit the CPU-side indexes only after both writes succeed.
        self.object_index_by_id = scene
            .objects
            .iter()
            .enumerate()
            .map(|(i, obj)| (obj.object_id, i as u32))
            .collect();

        self.batch_by_mesh_id = scene
            .batches
            .iter()
            .map(|batch| (batch.mesh_id, *batch))
            .collect();

        self.scene_snapshot = Some(scene);

        Ok(())
    }

    pub fn batch_index_count(&self, mesh_id: u32) -> Option<u32> {
        self.batch_by_mesh_id.get(&mesh_id).map(|b| b.index_count)
    }

    pub fn object_index_for_object_id(&self, object_id: u32) -> Option<u32> {
        self.object_index_by_id.get(&object_id).copied()
    }

    pub fn snapshot(&self) -> Option<&SceneSnapshot> {
        self.scene_snapshot.as_ref()
    }
}
