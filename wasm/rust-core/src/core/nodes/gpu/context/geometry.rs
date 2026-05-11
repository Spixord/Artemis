use crate::core::mesh::Mesh;
use crate::core::nodes::gpu::context::utils::{Aabb, ray_aabb, unproject_ray};
use crate::core::nodes::gpu::gmesh::GMesh;
use crate::core::nodes::gpu::shader::ShaderLayoutType;
use crate::core::nodes::types::OpCode;
use crate::core::registry::CORE_REGISTRY;
use crate::core::resources::pools::MeshHandle;
use glam::{Mat4, Vec3A, Vec4Swizzles};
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
    pipeline_cache: HashMap<OpCode, GpuComputePipeline>,
    gpu_meshes: Vec<Option<GMesh>>,
    mesh_to_object: HashMap<u32, u32>,
    object_aabbs: HashMap<u32, Aabb>,
    param_buffer: GpuBuffer,
}

#[allow(dead_code)]
impl GeometryState {
    pub(super) fn new(device: &GpuDevice) -> Result<Self, JsValue> {
        let geometry_layout = Self::make_geometry_layout(&device)?;
        let pipeline_cache = Self::build_compute_cache(&device, &geometry_layout);

        let param_buffer = device.create_buffer(&GpuBufferDescriptor::new(
            256.0,
            gpu_buffer_usage::UNIFORM | gpu_buffer_usage::COPY_DST,
        ))?;

        Ok(Self {
            geometry_layout,
            pipeline_cache,
            gpu_meshes: Vec::new(),
            mesh_to_object: HashMap::new(),
            object_aabbs: HashMap::new(),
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
    }

    pub(super) fn set_mesh_aabb(&mut self, mesh_handle: MeshHandle, aabb: Aabb) {
        let object_handle = match self.mesh_to_object.get(&mesh_handle.0).copied() {
            Some(h) => h,
            None => return,
        };

        self.object_aabbs
            .entry(object_handle)
            .and_modify(|b| {
                b.min = b.min.min(aabb.min);
                b.max = b.max.max(aabb.max);
            })
            .or_insert(aabb);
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

    pub(super) fn pick_object(
        &self,
        ndc_x: f32,
        ndc_y: f32,
        proj: &[f32; 16],
        view: &[f32; 16],
    ) -> u32 {
        let proj_m = Mat4::from_cols_array(proj);
        let view_m = Mat4::from_cols_array(view);

        let inv_vp = (proj_m * view_m).inverse();
        let origin = view_m.inverse().w_axis.xyz().into();

        let (_, dir) = unproject_ray(ndc_x, ndc_y, &inv_vp);

        let mut closest_t = f32::MAX;
        let mut closest: u32 = u32::MAX;

        for (mesh_idx, _slot) in self.gpu_meshes.iter().enumerate() {
            let object_handle = match self.mesh_to_object.get(&(mesh_idx as u32)).copied() {
                Some(h) => h,
                None => continue,
            };
            let aabb = match self.object_aabbs.get(&object_handle) {
                Some(a) => a,
                None => continue,
            };

            if let Some(t) = ray_aabb(origin, dir, aabb) {
                if t < closest_t {
                    closest_t = t;
                    closest = object_handle;
                }
            }
        }

        closest
    }

    pub(super) fn upload_cpu_mesh(
        &mut self,
        device: &GpuDevice,
        queue: &GpuQueue,
        mesh_handle: MeshHandle,
        mesh: &Mesh,
    ) -> Result<(), JsValue> {
        let vertex_count = mesh.positions().len();
        if vertex_count == 0 {
            return Ok(());
        }

        let positions = mesh.positions();

        let normals_owned;
        let normals: &[Vec3A] = if mesh.normals().len() == vertex_count {
            mesh.normals()
        } else {
            normals_owned = mesh.flat_normals();
            normals_owned.as_slice()
        };

        let indices_owned;
        let indices: &[u32] = if mesh.indices().is_empty() && !mesh.face_counts().is_empty() {
            indices_owned = mesh.triangulated_indices();
            indices_owned.as_slice()
        } else {
            mesh.indices()
        };

        let index_count = indices.len();
        if index_count == 0 {
            return Ok(());
        }

        let idx = mesh_handle.0 as usize;
        if idx >= self.gpu_meshes.len() {
            self.gpu_meshes.resize_with(idx + 1, || None);
        }

        let existing_counts = self
            .gpu_meshes
            .get(idx)
            .and_then(|o| o.as_ref())
            .map(|gm| (gm.vertex_count, gm.index_count));

        let needs_new_buffers = existing_counts != Some((vertex_count as u32, index_count as u32));

        if needs_new_buffers {
            let uv_usage =
                gpu_buffer_usage::VERTEX | gpu_buffer_usage::COPY_DST | gpu_buffer_usage::STORAGE;
            let vert_usage = gpu_buffer_usage::VERTEX | gpu_buffer_usage::COPY_DST;
            let idx_usage =
                gpu_buffer_usage::INDEX | gpu_buffer_usage::COPY_DST | gpu_buffer_usage::STORAGE;
            let vert_usage_ext = vert_usage | gpu_buffer_usage::STORAGE;

            let pos_buf = device.create_buffer(&{
                let d = GpuBufferDescriptor::new((vertex_count * 12) as f64, vert_usage_ext);
                d.set_label(&format!("cpu_pos_{}", mesh_handle.0));
                d
            })?;
            let norm_buf = device.create_buffer(&{
                let d = GpuBufferDescriptor::new((vertex_count * 12) as f64, vert_usage_ext);
                d.set_label(&format!("cpu_norm_{}", mesh_handle.0));
                d
            })?;
            let uv_buf = device.create_buffer(&{
                let d = GpuBufferDescriptor::new((vertex_count * 8) as f64, uv_usage);
                d.set_label(&format!("cpu_uv_{}", mesh_handle.0));
                d
            })?;
            let idx_buf = device.create_buffer(&{
                let d = GpuBufferDescriptor::new((index_count * 4) as f64, idx_usage);
                d.set_label(&format!("cpu_idx_{}", mesh_handle.0));
                d
            })?;

            let gm = self.gpu_meshes[idx].get_or_insert_with(GMesh::new);
            gm.set_vertex_buffers(
                Some(pos_buf.clone()),
                Some(norm_buf.clone()),
                Some(uv_buf.clone()),
                vertex_count as u32,
            );
            gm.set_index_buffer(Some(idx_buf.clone()), index_count as u32);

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
            entries.push(&GpuBindGroupEntry::new(4, &GpuBufferBinding::new(&idx_buf)));

            let desc = GpuBindGroupDescriptor::new(&entries, &self.geometry_layout);
            desc.set_label(&format!("cpu_geo_bg_{}", mesh_handle.0));
            gm.bind_group = Some(device.create_bind_group(&desc));
        }

        let gm = self.gpu_meshes[idx].as_ref().unwrap();

        let pos_flat: Vec<f32> = positions.iter().flat_map(|p| [p.x, p.y, p.z]).collect();
        queue.write_buffer_with_f64_and_u8_array(
            gm.position_buffer.as_ref().unwrap(),
            0.0,
            &Uint8Array::from(bytemuck::cast_slice::<f32, u8>(&pos_flat)),
        )?;

        let norm_flat: Vec<f32> = normals.iter().flat_map(|n| [n.x, n.y, n.z]).collect();
        queue.write_buffer_with_f64_and_u8_array(
            gm.normal_buffer.as_ref().unwrap(),
            0.0,
            &Uint8Array::from(bytemuck::cast_slice::<f32, u8>(&norm_flat)),
        )?;

        let uv_flat: Vec<f32> = if mesh.uvs().len() == vertex_count {
            mesh.uvs().iter().flat_map(|uv| [uv.x, uv.y]).collect()
        } else {
            vec![0.0f32; vertex_count * 2]
        };
        queue.write_buffer_with_f64_and_u8_array(
            gm.uv_buffer.as_ref().unwrap(),
            0.0,
            &Uint8Array::from(bytemuck::cast_slice::<f32, u8>(&uv_flat)),
        )?;

        queue.write_buffer_with_f64_and_u8_array(
            gm.index_buffer.as_ref().unwrap(),
            0.0,
            &Uint8Array::from(bytemuck::cast_slice::<u32, u8>(indices)),
        )?;

        if !positions.is_empty() {
            let (mut mn, mut mx) = (positions[0], positions[0]);
            for &p in positions {
                mn = mn.min(p);
                mx = mx.max(p);
            }
            self.object_aabbs
                .entry(
                    self.mesh_to_object
                        .get(&mesh_handle.0)
                        .copied()
                        .unwrap_or(mesh_handle.0),
                )
                .and_modify(|b| {
                    b.min = b.min.min(mn);
                    b.max = b.max.max(mx);
                })
                .or_insert(Aabb { min: mn, max: mx });
        }

        Ok(())
    }

    pub(super) fn mesh(&self, handle: MeshHandle) -> Option<&GMesh> {
        self.gpu_meshes
            .get(handle.0 as usize)
            .and_then(|m| m.as_ref())
    }

    pub(super) fn mesh_mut(&mut self, handle: MeshHandle) -> Option<&mut GMesh> {
        self.gpu_meshes
            .get_mut(handle.0 as usize)
            .and_then(|m| m.as_mut())
    }

    pub(super) fn meshes(&self) -> &[Option<GMesh>] {
        &self.gpu_meshes
    }

    pub(super) fn geometry_layout(&self) -> &GpuBindGroupLayout {
        &self.geometry_layout
    }

    pub(super) fn param_buffer(&self) -> &GpuBuffer {
        &self.param_buffer
    }

    pub(super) fn set_mesh_to_object(&mut self, mesh_handle: MeshHandle, object_handle: u32) {
        self.mesh_to_object.insert(mesh_handle.0, object_handle);
    }

    pub(super) fn mesh_indices_for_object(&self, object_handle: u32) -> Vec<usize> {
        self.mesh_to_object
            .iter()
            .filter_map(|(mesh_idx, obj)| {
                if *obj == object_handle {
                    Some(*mesh_idx as usize)
                } else {
                    None
                }
            })
            .collect()
    }
}
