use crate::core::mesh::Mesh;
use crate::core::nodes::gpu::gmesh::GMesh;
use crate::core::nodes::gpu::registry::{snapshot_shader_defs, ShaderLayoutType};
use crate::core::nodes::types::{OpCode, Registers};
use crate::core::resources::pools::{MeshHandle, MeshPool};
use futures_intrusive::channel::shared::oneshot_channel;
use std::collections::{HashMap, VecDeque};
use wgpu::util::DeviceExt;

pub struct GpuContext {
    device: wgpu::Device,
    queue: wgpu::Queue,
    register_layout: wgpu::BindGroupLayout,
    geometry_layout: wgpu::BindGroupLayout,
    pipeline_cache: HashMap<OpCode, wgpu::ComputePipeline>,
    gpu_meshes: Vec<Option<GMesh>>,
    free_gpu_slots: VecDeque<u32>,
}

impl GpuContext {
    pub async fn new(device: wgpu::Device, queue: wgpu::Queue) -> Self {
        let register_layout = Self::create_register_layout(&device);
        let geometry_layout = Self::create_geometry_layout(&device);
        let pipeline_cache =
            Self::build_pipeline_cache(&device, &register_layout, &geometry_layout);

        Self {
            device,
            queue,
            register_layout,
            geometry_layout,
            pipeline_cache,
            gpu_meshes: Vec::new(),
            free_gpu_slots: VecDeque::new(),
        }
    }

    fn create_register_layout(device: &wgpu::Device) -> wgpu::BindGroupLayout {
        device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("Register Layout"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::COMPUTE,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Storage { read_only: false },
                    has_dynamic_offset: false,
                    min_binding_size: None,
                },
                count: None,
            }],
        })
    }

    fn create_geometry_layout(device: &wgpu::Device) -> wgpu::BindGroupLayout {
        device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("Geometry Layout"),
            entries: &[
                // Uniforms
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
                // Positions
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Storage { read_only: false },
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
                //Normals
                wgpu::BindGroupLayoutEntry {
                    binding: 2,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Storage { read_only: false },
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
                // UVs
                wgpu::BindGroupLayoutEntry {
                    binding: 3,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Storage { read_only: false },
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
            ],
        })
    }

    fn build_pipeline_cache(
        device: &wgpu::Device,
        register_layout: &wgpu::BindGroupLayout,
        geometry_layout: &wgpu::BindGroupLayout,
    ) -> HashMap<OpCode, wgpu::ComputePipeline> {
        let shader_defs = snapshot_shader_defs();

        let mut pipeline_layouts: HashMap<ShaderLayoutType, wgpu::PipelineLayout> = HashMap::new();

        // Math pipeline layout
        let math_pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("pipeline_layout_math"),
            bind_group_layouts: &[register_layout],
            push_constant_ranges: &[],
        });
        pipeline_layouts.insert(ShaderLayoutType::Math, math_pl);

        // Geometry pipeline layout
        let geom_pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("pipeline_layout_geometry"),
            bind_group_layouts: &[geometry_layout],
            push_constant_ranges: &[],
        });
        pipeline_layouts.insert(ShaderLayoutType::Geometry, geom_pl);

        // Build pipelines for each shader
        let mut pipeline_cache: HashMap<OpCode, wgpu::ComputePipeline> = HashMap::new();
        for (opcode, def) in shader_defs.into_iter() {
            let pipeline_layout = pipeline_layouts
                .get(&def.layout)
                .expect("pipeline_layout for shader layout missing");

            let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
                label: Some(&format!("shader_{:?}", opcode)),
                source: wgpu::ShaderSource::Wgsl(def.source.into()),
            });

            let pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
                label: Some(&format!("pipeline_{:?}", opcode)),
                layout: Some(pipeline_layout),
                module: &module,
                compilation_options: Default::default(),
                cache: None,
                entry_point: def.entry_point,
            });

            pipeline_cache.insert(opcode, pipeline);
        }

        pipeline_cache
    }

    fn ensure_gpu_slot(&mut self, handle: MeshHandle) {
        let idx = handle.0 as usize;
        if idx >= self.gpu_meshes.len() {
            self.gpu_meshes.resize_with(idx + 1, || None);
        }
        if self.gpu_meshes[idx].is_none() {
            self.gpu_meshes[idx] = Some(GMesh::new());
        }
    }

    pub fn upload_mesh_if_needed(&mut self, handle: MeshHandle, mesh_pool: &MeshPool) {
        let mesh = match mesh_pool.get(handle) {
            Some(m) => m,
            None => return,
        };

        self.ensure_gpu_slot(handle);

        let idx = handle.0 as usize;
        let gm = self.gpu_meshes[idx].as_mut().expect("gpu slot created");
        let mesh_ver = mesh.topology_version();
        if gm.cpu_version_uploaded == mesh_ver {
            return;
        }

        gm.upload_from_mesh(&self.device, &self.queue, mesh);

        gm.cpu_version_uploaded = mesh_ver;
    }

    async fn map_read_buffer(device: &wgpu::Device, buffer: &wgpu::Buffer) -> Vec<u8> {
        let slice = buffer.slice(..);

        let (sender, receiver) = oneshot_channel();

        slice.map_async(wgpu::MapMode::Read, move |res| {
            sender.send(res).unwrap();
        });

        receiver.receive().await.unwrap().unwrap();

        let data = slice.get_mapped_range().to_vec();
        buffer.unmap();
        data
    }

    pub async fn read_mesh_back(&self, handle: MeshHandle, mesh: &mut Mesh) {
        let gm = match self
            .gpu_meshes
            .get(handle.0 as usize)
            .and_then(|o| o.as_ref())
        {
            Some(g) => g,
            None => return,
        };

        // Create staging buffers
        let position_staging = self.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("pos_staging"),
            size: gm.position_capacity,
            usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });

        let normal_staging = self.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("norm_staging"),
            size: gm.normal_capacity,
            usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });

        let uv_staging = self.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("uv_staging"),
            size: gm.uv_capacity,
            usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });

        // Encode copies
        let mut encoder = self
            .device
            .create_command_encoder(&wgpu::CommandEncoderDescriptor::default());

        encoder.copy_buffer_to_buffer(
            gm.position_buffer.as_ref().unwrap(),
            0,
            &position_staging,
            0,
            gm.position_capacity,
        );

        encoder.copy_buffer_to_buffer(
            gm.normal_buffer.as_ref().unwrap(),
            0,
            &normal_staging,
            0,
            gm.normal_capacity,
        );

        encoder.copy_buffer_to_buffer(
            gm.uv_buffer.as_ref().unwrap(),
            0,
            &uv_staging,
            0,
            gm.uv_capacity,
        );

        self.queue.submit(Some(encoder.finish()));

        let pos_bytes = Self::map_read_buffer(&self.device, &position_staging).await;
        let norm_bytes = Self::map_read_buffer(&self.device, &normal_staging).await;
        let uv_bytes = Self::map_read_buffer(&self.device, &uv_staging).await;

        let pos: &[f32] = bytemuck::cast_slice(&pos_bytes);
        let norm: &[f32] = bytemuck::cast_slice(&norm_bytes);
        let uv: &[f32] = bytemuck::cast_slice(&uv_bytes);

        // Write into mesh
        mesh.positions_mut().clear();
        mesh.positions_mut().extend_from_slice(pos);

        mesh.normals_mut().clear();
        mesh.normals_mut().extend_from_slice(norm);

        mesh.uvs_mut().clear();
        mesh.uvs_mut().extend_from_slice(uv);
    }

    pub fn evict_mesh(&mut self, handle: MeshHandle) {
        if let Some(slot) = self.gpu_meshes.get_mut(handle.0 as usize) {
            if let Some(gm) = slot {
                gm.destroy();
            }
            *slot = None;
            self.free_gpu_slots.push_back(handle.0);
        }
    }

    pub fn dispatch_batch(
        &self,
        opcode: OpCode,
        range: std::ops::Range<u32>,
        regs: &mut Registers,
    ) {
        let f32_buffer = self
            .device
            .create_buffer_init(&wgpu::util::BufferInitDescriptor {
                label: Some("f32 Registers"),
                contents: bytemuck::cast_slice(&regs.f32s),
                usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_SRC,
            });

        let bind_group = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            layout: &self.register_layout,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: f32_buffer.as_entire_binding(),
            }],
            label: None,
        });

        let mut encoder = self
            .device
            .create_command_encoder(&wgpu::CommandEncoderDescriptor::default());
        {
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor::default());
            if let Some(pipeline) = self.pipeline_cache.get(&opcode) {
                pass.set_pipeline(pipeline);
                pass.set_bind_group(0, &bind_group, &[]);
                pass.dispatch_workgroups(range.len() as u32, 1, 1);
            }
        }

        self.queue.submit(Some(encoder.finish()));
    }

    pub fn dispatch_geometry(
        &mut self,
        opcode: OpCode,
        params: &[u8],
        mesh_handle: MeshHandle,
        mesh_pool: &MeshPool,
    ) {
        // Ensure CPU to GPU sync
        self.upload_mesh_if_needed(mesh_handle, mesh_pool);

        // Get GMesh
        let gm = self
            .gpu_meshes
            .get(mesh_handle.0 as usize)
            .and_then(|o| o.as_ref())
            .expect("GMesh missing after upload");

        let position_buffer = gm
            .position_buffer
            .as_ref()
            .expect("pos_buffer should exist after upload");

        let normal_buffer = gm
            .normal_buffer
            .as_ref()
            .expect("pos_buffer should exist after upload");

        let uv_buffer = gm
            .uv_buffer
            .as_ref()
            .expect("pos_buffer should exist after upload");

        let param_buf = self
            .device
            .create_buffer_init(&wgpu::util::BufferInitDescriptor {
                label: Some("Prim Params"),
                contents: params,
                usage: wgpu::BufferUsages::UNIFORM,
            });

        let bind_group = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            layout: &self.geometry_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: param_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: position_buffer.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: normal_buffer.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: uv_buffer.as_entire_binding(),
                },
            ],
            label: None,
        });

        let pipeline = self.pipeline_cache.get(&opcode).expect("Pipeline missing");
        let mut encoder = self
            .device
            .create_command_encoder(&wgpu::CommandEncoderDescriptor::default());
        {
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor::default());
            pass.set_pipeline(pipeline);
            pass.set_bind_group(0, &bind_group, &[]);
            pass.dispatch_workgroups(1, 1, 1);
        }
        self.queue.submit(Some(encoder.finish()));
    }
}
