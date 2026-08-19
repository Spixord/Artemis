use crate::core::nodes::gpu::gmesh::GMesh;
use crate::core::nodes::gpu::shader::ShaderLayoutType;
use crate::core::nodes::types::OpCode;
use crate::core::registry::CORE_REGISTRY;
use crate::core::resources::mesh::Mesh;
use artemis_plugin_api::{MeshHandle, ObjectHandle};
use js_sys::{Array, Uint8Array};
use std::collections::HashMap;
use wasm_bindgen::JsValue;
use web_sys::{
    GpuBindGroupDescriptor, GpuBindGroupEntry, GpuBindGroupLayout, GpuBindGroupLayoutDescriptor,
    GpuBindGroupLayoutEntry, GpuBuffer, GpuBufferBinding, GpuBufferBindingLayout,
    GpuBufferBindingType, GpuBufferDescriptor, GpuCommandBufferDescriptor,
    GpuCommandEncoderDescriptor, GpuComputePassDescriptor, GpuComputePipeline,
    GpuComputePipelineDescriptor, GpuDevice, GpuPipelineLayoutDescriptor, GpuProgrammableStage,
    GpuQueue, GpuShaderModuleDescriptor, gpu_buffer_usage, gpu_shader_stage,
};

pub(super) struct GeometryState {
    geometry_layout: GpuBindGroupLayout,
    geometry_layout_ro: GpuBindGroupLayout,
    pipeline_cache: HashMap<OpCode, GpuComputePipeline>,
    gpu_meshes: Vec<Option<GMesh>>,
    mesh_to_object: HashMap<MeshHandle, ObjectHandle>,
    param_buffer: GpuBuffer,
}

impl GeometryState {
    pub(super) fn new(device: &GpuDevice) -> Result<Self, JsValue> {
        let geometry_layout = Self::make_geometry_layout(&device)?;
        let geometry_layout_ro = Self::make_geometry_layout_ro(&device)?;
        let pipeline_cache = Self::build_compute_cache(&device, &geometry_layout);

        let param_buffer = device.create_buffer(&GpuBufferDescriptor::new(
            256.0,
            gpu_buffer_usage::UNIFORM | gpu_buffer_usage::COPY_DST,
        ))?;

        Ok(Self {
            geometry_layout,
            geometry_layout_ro,
            pipeline_cache,
            gpu_meshes: Vec::new(),
            mesh_to_object: HashMap::new(),
            param_buffer,
        })
    }

    fn make_geometry_layout(device: &GpuDevice) -> Result<GpuBindGroupLayout, JsValue> {
        let entries = Array::new();
        for i in 0..5u32 {
            let e = GpuBindGroupLayoutEntry::new(i, gpu_shader_stage::COMPUTE);
            let bl = GpuBufferBindingLayout::new();
            bl.set_type(if i == 0 {
                GpuBufferBindingType::Uniform
            } else {
                GpuBufferBindingType::Storage
            });
            e.set_buffer(&bl);
            entries.push(&e);
        }
        let desc = GpuBindGroupLayoutDescriptor::new(&entries);
        desc.set_label("geometry_layout");
        device.create_bind_group_layout(&desc)
    }

    fn make_geometry_layout_ro(device: &GpuDevice) -> Result<GpuBindGroupLayout, JsValue> {
        let entries = Array::new();
        for i in 0..5u32 {
            let e = GpuBindGroupLayoutEntry::new(
                i,
                gpu_shader_stage::COMPUTE | gpu_shader_stage::VERTEX | gpu_shader_stage::FRAGMENT,
            );
            let bl = GpuBufferBindingLayout::new();
            bl.set_type(if i == 0 {
                GpuBufferBindingType::Uniform
            } else {
                GpuBufferBindingType::ReadOnlyStorage
            });
            e.set_buffer(&bl);
            entries.push(&e);
        }
        let desc = GpuBindGroupLayoutDescriptor::new(&entries);
        desc.set_label("geometry_layout_ro");
        device.create_bind_group_layout(&desc)
    }

    fn build_compute_cache(
        device: &GpuDevice,
        geometry_layout: &GpuBindGroupLayout,
    ) -> HashMap<OpCode, GpuComputePipeline> {
        let layouts = Array::new();
        layouts.push(geometry_layout);
        let pl = device.create_pipeline_layout(&GpuPipelineLayoutDescriptor::new(&layouts));

        CORE_REGISTRY
            .shaders
            .iter()
            .filter(|def| def.layout == ShaderLayoutType::Geometry)
            .map(|def| {
                let sm = GpuShaderModuleDescriptor::new(def.source);
                let module = device.create_shader_module(&sm);
                let stage = GpuProgrammableStage::new(&module);
                if let Some(ep) = def.entry_point {
                    stage.set_entry_point(ep);
                }
                (
                    def.opcode,
                    device.create_compute_pipeline(&GpuComputePipelineDescriptor::new(&pl, &stage)),
                )
            })
            .collect()
    }

    pub(super) fn set_mesh_buffers(
        &mut self,
        device: &GpuDevice,
        handle: MeshHandle,
        pos: GpuBuffer,
        norm: GpuBuffer,
        uv: GpuBuffer,
        tangent: GpuBuffer,
        index: GpuBuffer,
        vertex_count: u32,
        index_count: u32,
    ) {
        let idx = handle.0 as usize;
        if idx >= self.gpu_meshes.len() {
            self.gpu_meshes.resize_with(idx + 1, || None);
        }
        let gm = self.gpu_meshes[idx].get_or_insert_with(GMesh::new);
        gm.set_vertex_buffers(
            Some(pos.clone()),
            Some(norm.clone()),
            Some(uv.clone()),
            Some(tangent.clone()),
            vertex_count,
        );
        gm.set_index_buffer(Some(index.clone()), index_count);

        let entries = Array::new();
        entries.push(&GpuBindGroupEntry::new(
            0,
            &GpuBufferBinding::new(&self.param_buffer),
        ));
        entries.push(&GpuBindGroupEntry::new(1, &GpuBufferBinding::new(&pos)));
        entries.push(&GpuBindGroupEntry::new(2, &GpuBufferBinding::new(&norm)));
        entries.push(&GpuBindGroupEntry::new(3, &GpuBufferBinding::new(&uv)));
        entries.push(&GpuBindGroupEntry::new(4, &GpuBufferBinding::new(&index)));

        let desc = GpuBindGroupDescriptor::new(&entries, &self.geometry_layout);
        desc.set_label(&format!("geometry_bg_{}", handle.0));
        gm.bind_group = Some(device.create_bind_group(&desc));

        let ro_desc = GpuBindGroupDescriptor::new(&entries, &self.geometry_layout_ro);
        ro_desc.set_label(&format!("geometry_bg_ro_{}", handle.0));
        gm.bind_group_ro = Some(device.create_bind_group(&ro_desc));
    }

    pub(super) fn dispatch_geometry(
        &self,
        device: &GpuDevice,
        queue: &GpuQueue,
        opcode: OpCode,
        params: &[u8],
        handle: MeshHandle,
    ) {
        let gm = match self
            .gpu_meshes
            .get(handle.0 as usize)
            .and_then(|o| o.as_ref())
        {
            Some(m) if m.bind_group.is_some() => m,
            _ => {
                web_sys::console::error_1(
                    &"dispatch_geometry: bind group missing — call set_mesh_buffers first".into(),
                );
                return;
            }
        };
        let pipeline = match self.pipeline_cache.get(&opcode) {
            Some(p) => p,
            None => {
                web_sys::console::error_1(
                    &format!("dispatch_geometry: no pipeline for {:?}", opcode).into(),
                );
                return;
            }
        };

        queue
            .write_buffer_with_u32_and_u8_array(&self.param_buffer, 0, &Uint8Array::from(params))
            .expect("write params");

        let n = gm.vertex_count.max(gm.index_count);
        if n == 0 {
            web_sys::console::warn_1(&"dispatch_geometry: zero-sized mesh".into());
            return;
        }

        let encoder =
            device.create_command_encoder_with_descriptor(&GpuCommandEncoderDescriptor::new());

        let pass = encoder.begin_compute_pass_with_descriptor(&GpuComputePassDescriptor::new());
        pass.set_pipeline(pipeline);
        pass.set_bind_group(0, gm.bind_group.as_ref());
        pass.dispatch_workgroups((n + 63) / 64);
        pass.end();

        let cmds = Array::new();
        cmds.push(&encoder.finish_with_descriptor(&GpuCommandBufferDescriptor::new()));
        queue.submit(&cmds);
    }

    pub(super) fn upload_mesh(
        &mut self,
        device: &GpuDevice,
        queue: &GpuQueue,
        mesh_handle: MeshHandle,
        mesh: &mut Mesh,
    ) -> Result<(), JsValue> {
        if mesh.positions().is_empty() {
            return Ok(());
        }

        // Render requirements.
        //
        // Do not rebuild topology or overlay metadata here. The renderer only
        // needs render attributes and triangle indices.
        mesh.ensure_indices();
        mesh.ensure_normals();
        mesh.ensure_tangents();

        let vertex_count = mesh.positions().len() as u32;
        let index_count = mesh.indices().len() as u32;

        if index_count == 0 {
            return Ok(());
        }

        self.ensure_gpu_mesh_capacity(device, mesh_handle, vertex_count, index_count)?;

        let idx = mesh_handle.0 as usize;

        // Positions
        let positions_revision = mesh.positions_revision();

        let needs_positions = self
            .gpu_meshes
            .get(idx)
            .and_then(|m| m.as_ref())
            .and_then(|gm| gm.positions_revision)
            != Some(positions_revision);

        if needs_positions {
            let gm = self
                .gpu_meshes
                .get(idx)
                .and_then(|m| m.as_ref())
                .ok_or_else(|| JsValue::from_str("GPU mesh missing after allocation"))?;

            write_positions(queue, gm, mesh)?;

            if let Some(gm) = self.gpu_meshes[idx].as_mut() {
                gm.positions_revision = Some(positions_revision);
            }
        }

        // Normals
        let normals_revision = mesh.normals_revision();

        let needs_normals = self
            .gpu_meshes
            .get(idx)
            .and_then(|m| m.as_ref())
            .and_then(|gm| gm.normals_revision)
            != Some(normals_revision);

        if needs_normals {
            let gm = self
                .gpu_meshes
                .get(idx)
                .and_then(|m| m.as_ref())
                .ok_or_else(|| JsValue::from_str("GPU mesh missing after allocation"))?;

            write_normals(queue, gm, mesh)?;

            if let Some(gm) = self.gpu_meshes[idx].as_mut() {
                gm.normals_revision = Some(normals_revision);
            }
        }

        // UVs
        let uvs_revision = mesh.uvs_revision();

        let needs_uvs = self
            .gpu_meshes
            .get(idx)
            .and_then(|m| m.as_ref())
            .and_then(|gm| gm.uvs_revision)
            != Some(uvs_revision);

        if needs_uvs {
            let gm = self
                .gpu_meshes
                .get(idx)
                .and_then(|m| m.as_ref())
                .ok_or_else(|| JsValue::from_str("GPU mesh missing after allocation"))?;

            write_uvs(queue, gm, mesh)?;

            if let Some(gm) = self.gpu_meshes[idx].as_mut() {
                gm.uvs_revision = Some(uvs_revision);
            }
        }

        // Tangents
        let tangents_revision = mesh.tangents_revision();

        let needs_tangents = self
            .gpu_meshes
            .get(idx)
            .and_then(|m| m.as_ref())
            .and_then(|gm| gm.tangents_revision)
            != Some(tangents_revision);

        if needs_tangents {
            let gm = self
                .gpu_meshes
                .get(idx)
                .and_then(|m| m.as_ref())
                .ok_or_else(|| JsValue::from_str("GPU mesh missing after allocation"))?;

            write_tangents(queue, gm, mesh)?;

            if let Some(gm) = self.gpu_meshes[idx].as_mut() {
                gm.tangents_revision = Some(tangents_revision);
            }
        }

        // Indices
        let indices_revision = mesh.indices_revision();

        let needs_indices = self
            .gpu_meshes
            .get(idx)
            .and_then(|m| m.as_ref())
            .and_then(|gm| gm.indices_revision)
            != Some(indices_revision);

        if needs_indices {
            let gm = self
                .gpu_meshes
                .get(idx)
                .and_then(|m| m.as_ref())
                .ok_or_else(|| JsValue::from_str("GPU mesh missing after allocation"))?;

            write_indices(queue, gm, mesh)?;

            if let Some(gm) = self.gpu_meshes[idx].as_mut() {
                gm.indices_revision = Some(indices_revision);
            }
        }

        if let Some(gm) = self.gpu_meshes[idx].as_mut() {
            gm.vertex_count = vertex_count;
            gm.index_count = index_count;
        }

        Ok(())
    }

    pub(super) fn mesh(&self, handle: MeshHandle) -> Option<&GMesh> {
        self.gpu_meshes
            .get(handle.0 as usize)
            .and_then(|m| m.as_ref())
    }

    pub(super) fn meshes(&self) -> &[Option<GMesh>] {
        &self.gpu_meshes
    }

    pub(super) fn geometry_layout_ro(&self) -> &GpuBindGroupLayout {
        &self.geometry_layout_ro
    }

    pub(super) fn set_mesh_to_object(
        &mut self,
        mesh_handle: MeshHandle,
        object_handle: ObjectHandle,
    ) {
        self.mesh_to_object.insert(mesh_handle, object_handle);
    }

    pub(super) fn mesh_indices_for_object(&self, object_handle: ObjectHandle) -> Vec<usize> {
        self.mesh_to_object
            .iter()
            .filter_map(|(mesh_handle, &obj_handle)| {
                if obj_handle == object_handle {
                    Some(mesh_handle.0 as usize)
                } else {
                    None
                }
            })
            .collect()
    }

    fn ensure_gpu_mesh_capacity(
        &mut self,
        device: &GpuDevice,
        mesh_handle: MeshHandle,
        vertex_count: u32,
        index_count: u32,
    ) -> Result<(), JsValue> {
        let idx = mesh_handle.0 as usize;

        if idx >= self.gpu_meshes.len() {
            self.gpu_meshes.resize_with(idx + 1, || None);
        }

        let needs_allocation = self
            .gpu_meshes
            .get(idx)
            .and_then(|mesh| mesh.as_ref())
            .map(|gm| {
                vertex_count > gm.vertex_capacity
                    || index_count > gm.index_capacity
                    || gm.position_buffer.is_none()
                    || gm.normal_buffer.is_none()
                    || gm.uv_buffer.is_none()
                    || gm.tangent_buffer.is_none()
                    || gm.index_buffer.is_none()
            })
            .unwrap_or(true);

        if !needs_allocation {
            if let Some(gm) = self.gpu_meshes[idx].as_mut() {
                gm.vertex_count = vertex_count;
                gm.index_count = index_count;
            }

            return Ok(());
        }

        let old_vertex_capacity = self
            .gpu_meshes
            .get(idx)
            .and_then(|m| m.as_ref())
            .map(|gm| gm.vertex_capacity)
            .unwrap_or(0);

        let old_index_capacity = self
            .gpu_meshes
            .get(idx)
            .and_then(|m| m.as_ref())
            .map(|gm| gm.index_capacity)
            .unwrap_or(0);

        let vertex_capacity = grow_capacity(old_vertex_capacity, vertex_count);
        let index_capacity = grow_capacity(old_index_capacity, index_count);

        self.allocate_gpu_mesh_buffers(
            device,
            mesh_handle,
            vertex_capacity,
            index_capacity,
            vertex_count,
            index_count,
        )
    }

    fn allocate_gpu_mesh_buffers(
        &mut self,
        device: &GpuDevice,
        mesh_handle: MeshHandle,
        vertex_capacity: u32,
        index_capacity: u32,
        vertex_count: u32,
        index_count: u32,
    ) -> Result<(), JsValue> {
        let idx = mesh_handle.0 as usize;

        let uv_usage =
            gpu_buffer_usage::VERTEX | gpu_buffer_usage::COPY_DST | gpu_buffer_usage::STORAGE;

        let vert_usage = gpu_buffer_usage::VERTEX | gpu_buffer_usage::COPY_DST;

        let idx_usage =
            gpu_buffer_usage::INDEX | gpu_buffer_usage::COPY_DST | gpu_buffer_usage::STORAGE;

        let vert_usage_ext = vert_usage | gpu_buffer_usage::STORAGE;

        let tangent_usage = gpu_buffer_usage::VERTEX | gpu_buffer_usage::COPY_DST;

        let pos_buf = device.create_buffer(&{
            let desc =
                GpuBufferDescriptor::new((vertex_capacity as u64 * 12) as f64, vert_usage_ext);
            desc.set_label(&format!("mesh_position_{}", mesh_handle.0));
            desc
        })?;

        let norm_buf = device.create_buffer(&{
            let desc =
                GpuBufferDescriptor::new((vertex_capacity as u64 * 12) as f64, vert_usage_ext);
            desc.set_label(&format!("mesh_normal_{}", mesh_handle.0));
            desc
        })?;

        let uv_buf = device.create_buffer(&{
            let desc = GpuBufferDescriptor::new((vertex_capacity as u64 * 8) as f64, uv_usage);
            desc.set_label(&format!("mesh_uv_{}", mesh_handle.0));
            desc
        })?;

        let tangent_buf = device.create_buffer(&{
            let desc =
                GpuBufferDescriptor::new((vertex_capacity as u64 * 12) as f64, tangent_usage);
            desc.set_label(&format!("mesh_tangent_{}", mesh_handle.0));
            desc
        })?;

        let index_buf = device.create_buffer(&{
            let desc = GpuBufferDescriptor::new((index_capacity as u64 * 4) as f64, idx_usage);
            desc.set_label(&format!("mesh_index_{}", mesh_handle.0));
            desc
        })?;

        let gm = self.gpu_meshes[idx].get_or_insert_with(GMesh::new);

        gm.set_vertex_buffers(
            Some(pos_buf.clone()),
            Some(norm_buf.clone()),
            Some(uv_buf.clone()),
            Some(tangent_buf.clone()),
            vertex_count,
        );

        gm.set_index_buffer(Some(index_buf.clone()), index_count);

        gm.vertex_capacity = vertex_capacity;
        gm.index_capacity = index_capacity;

        // New buffers have no GPU contents corresponding to the CPU revisions.
        gm.positions_revision = None;
        gm.normals_revision = None;
        gm.uvs_revision = None;
        gm.tangents_revision = None;
        gm.indices_revision = None;

        let entries = Array::new();

        entries.push(&GpuBindGroupEntry::new(
            0,
            &GpuBufferBinding::new(&self.param_buffer),
        ));

        entries.push(&GpuBindGroupEntry::new(1, &GpuBufferBinding::new(&pos_buf)));

        entries.push(&GpuBindGroupEntry::new(
            2,
            &GpuBufferBinding::new(&norm_buf),
        ));

        entries.push(&GpuBindGroupEntry::new(3, &GpuBufferBinding::new(&uv_buf)));

        entries.push(&GpuBindGroupEntry::new(
            4,
            &GpuBufferBinding::new(&index_buf),
        ));

        let desc = GpuBindGroupDescriptor::new(&entries, &self.geometry_layout);

        desc.set_label(&format!("geometry_bg_{}", mesh_handle.0));

        gm.bind_group = Some(device.create_bind_group(&desc));

        let ro_desc = GpuBindGroupDescriptor::new(&entries, &self.geometry_layout_ro);

        ro_desc.set_label(&format!("geometry_bg_ro_{}", mesh_handle.0));

        gm.bind_group_ro = Some(device.create_bind_group(&ro_desc));

        Ok(())
    }
}

fn grow_capacity(current: u32, required: u32) -> u32 {
    if current == 0 {
        return required.max(1);
    }

    if required <= current {
        return current;
    }

    let grown = ((current as f64) * 1.5).ceil() as u32;
    grown.max(required)
}

fn write_positions(queue: &GpuQueue, gm: &GMesh, mesh: &Mesh) -> Result<(), JsValue> {
    let flat: Vec<f32> = mesh
        .positions()
        .iter()
        .flat_map(|p| [p.x, p.y, p.z])
        .collect();

    queue.write_buffer_with_f64_and_u8_array(
        gm.position_buffer
            .as_ref()
            .ok_or_else(|| JsValue::from_str("GPU position buffer missing"))?,
        0.0,
        &Uint8Array::from(bytemuck::cast_slice::<f32, u8>(&flat)),
    )?;

    Ok(())
}

fn write_normals(queue: &GpuQueue, gm: &GMesh, mesh: &Mesh) -> Result<(), JsValue> {
    let flat: Vec<f32> = mesh
        .normals()
        .iter()
        .flat_map(|n| [n.x, n.y, n.z])
        .collect();

    queue.write_buffer_with_f64_and_u8_array(
        gm.normal_buffer
            .as_ref()
            .ok_or_else(|| JsValue::from_str("GPU normal buffer missing"))?,
        0.0,
        &Uint8Array::from(bytemuck::cast_slice::<f32, u8>(&flat)),
    )?;

    Ok(())
}

fn write_uvs(queue: &GpuQueue, gm: &GMesh, mesh: &Mesh) -> Result<(), JsValue> {
    let vertex_count = mesh.positions().len();

    let flat: Vec<f32> = if mesh.uvs().len() == vertex_count {
        mesh.uvs().iter().flat_map(|uv| [uv.x, uv.y]).collect()
    } else {
        vec![0.0; vertex_count * 2]
    };

    queue.write_buffer_with_f64_and_u8_array(
        gm.uv_buffer
            .as_ref()
            .ok_or_else(|| JsValue::from_str("GPU UV buffer missing"))?,
        0.0,
        &Uint8Array::from(bytemuck::cast_slice::<f32, u8>(&flat)),
    )?;

    Ok(())
}

fn write_tangents(queue: &GpuQueue, gm: &GMesh, mesh: &Mesh) -> Result<(), JsValue> {
    let flat: Vec<f32> = mesh
        .tangents()
        .iter()
        .flat_map(|t| [t.x, t.y, t.z])
        .collect();

    queue.write_buffer_with_f64_and_u8_array(
        gm.tangent_buffer
            .as_ref()
            .ok_or_else(|| JsValue::from_str("GPU tangent buffer missing"))?,
        0.0,
        &Uint8Array::from(bytemuck::cast_slice::<f32, u8>(&flat)),
    )?;

    Ok(())
}

fn write_indices(queue: &GpuQueue, gm: &GMesh, mesh: &Mesh) -> Result<(), JsValue> {
    queue.write_buffer_with_f64_and_u8_array(
        gm.index_buffer
            .as_ref()
            .ok_or_else(|| JsValue::from_str("GPU index buffer missing"))?,
        0.0,
        &Uint8Array::from(bytemuck::cast_slice::<u32, u8>(mesh.indices())),
    )?;

    Ok(())
}
