use crate::core::nodes::gpu::gmesh::GMesh;
use crate::core::nodes::gpu::render_shader::FORWARD_WGSL;
use crate::core::nodes::gpu::shader::ShaderLayoutType;
use crate::core::nodes::types::OpCode;
use crate::core::registry::CORE_REGISTRY;
use crate::core::resources::pools::MeshHandle;
use js_sys::{Array, Uint8Array};
use std::collections::HashMap;
use wasm_bindgen::JsValue;
use web_sys::{
    GpuBindGroup, GpuBindGroupDescriptor, GpuBindGroupEntry, GpuBindGroupLayout,
    GpuBindGroupLayoutDescriptor, GpuBindGroupLayoutEntry, GpuBuffer, GpuBufferBinding,
    GpuBufferBindingLayout, GpuBufferBindingType, GpuBufferDescriptor, GpuCanvasContext,
    GpuColorDict, GpuColorTargetState, GpuCommandBufferDescriptor, GpuCommandEncoderDescriptor,
    GpuComputePassDescriptor, GpuComputePipeline, GpuComputePipelineDescriptor, GpuDevice,
    GpuFragmentState, GpuIndexFormat, GpuLoadOp, GpuPipelineLayoutDescriptor, GpuPrimitiveState,
    GpuProgrammableStage, GpuQueue, GpuRenderPassColorAttachment, GpuRenderPassDescriptor,
    GpuRenderPipeline, GpuRenderPipelineDescriptor, GpuShaderModuleDescriptor, GpuStoreOp,
    GpuTextureFormat, GpuVertexAttribute, GpuVertexBufferLayout, GpuVertexFormat, GpuVertexState,
    GpuVertexStepMode, gpu_buffer_usage, gpu_shader_stage,
};

pub struct GpuContext {
    device: GpuDevice,
    queue: GpuQueue,
    geometry_layout: GpuBindGroupLayout,
    render_layout: GpuBindGroupLayout,
    pipeline_cache: HashMap<OpCode, GpuComputePipeline>,
    render_pipeline: Option<GpuRenderPipeline>,
    gpu_meshes: Vec<Option<GMesh>>,
    param_buffer: GpuBuffer,
    camera_buffer: GpuBuffer,
    camera_bind_group: Option<GpuBindGroup>,
    swapchain_format: Option<GpuTextureFormat>,
    canvas_context: Option<GpuCanvasContext>,
}

impl GpuContext {
    pub fn new(device: GpuDevice, queue: GpuQueue) -> Result<Self, JsValue> {
        let geometry_layout = Self::create_geometry_layout(&device)?;
        let pipeline_cache = Self::build_pipeline_cache(&device, &geometry_layout);

        let param_buffer = device.create_buffer(&GpuBufferDescriptor::new(
            256.0,
            gpu_buffer_usage::UNIFORM | gpu_buffer_usage::COPY_DST,
        ))?;

        let camera_buffer = device.create_buffer(&GpuBufferDescriptor::new(
            128.0,
            gpu_buffer_usage::UNIFORM | gpu_buffer_usage::COPY_DST,
        ))?;

        let render_layout = Self::create_render_layout(&device)?;

        Ok(Self {
            device,
            queue,
            geometry_layout,
            render_layout,
            pipeline_cache,
            render_pipeline: None,
            gpu_meshes: Vec::new(),
            param_buffer,
            camera_buffer,
            camera_bind_group: None,
            swapchain_format: None,
            canvas_context: None,
        })
    }

    fn create_geometry_layout(device: &GpuDevice) -> Result<GpuBindGroupLayout, JsValue> {
        let entries = Array::new();

        // Binding 0: Params (Uniform)
        // Binding 1: Positions (Storage)
        // Binding 2: Normals (Storage)
        // Binding 3: UVs (Storage)
        // Binding 4: Indices (Storage)
        for i in 0..5 {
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

        device.create_bind_group_layout(&desc)
    }

    fn create_render_layout(device: &GpuDevice) -> Result<GpuBindGroupLayout, JsValue> {
        let entries = Array::new();

        // Binding 0: Camera uniform (view + proj matrices)
        let entry =
            GpuBindGroupLayoutEntry::new(0, gpu_shader_stage::VERTEX | gpu_shader_stage::FRAGMENT);
        let buffer_layout = GpuBufferBindingLayout::new();
        buffer_layout.set_type(GpuBufferBindingType::Uniform);
        entry.set_buffer(&buffer_layout);
        entries.push(&entry);

        let desc = GpuBindGroupLayoutDescriptor::new(&entries);
        desc.set_label("render_layout");

        device.create_bind_group_layout(&desc)
    }

    pub fn set_canvas_context(
        &mut self,
        ctx: GpuCanvasContext,
        format: GpuTextureFormat,
    ) -> Result<(), JsValue> {
        self.canvas_context = Some(ctx);
        self.swapchain_format = Some(format);

        self.render_pipeline = Some(self.create_render_pipeline(format)?);
        self.camera_bind_group = Some(self.create_camera_bind_group()?);

        Ok(())
    }

    fn create_render_pipeline(
        &self,
        format: GpuTextureFormat,
    ) -> Result<GpuRenderPipeline, JsValue> {
        let shader_desc = GpuShaderModuleDescriptor::new(FORWARD_WGSL);
        shader_desc.set_label("forward_shader");
        let shader_module = self.device.create_shader_module(&shader_desc);

        let vertex_state = GpuVertexState::new(&shader_module);
        vertex_state.set_entry_point("vs");

        // Vertex, normal, and uv attribute buffers configuration
        let pos_attrs = Array::new();
        let pos_attr = GpuVertexAttribute::new(GpuVertexFormat::Float32x3, 0f64, 0);
        pos_attrs.push(&pos_attr);
        let pos_layout = GpuVertexBufferLayout::new(12f64, &pos_attrs);
        pos_layout.set_step_mode(GpuVertexStepMode::Vertex);

        let norm_attrs = Array::new();
        let norm_attr = GpuVertexAttribute::new(GpuVertexFormat::Float32x3, 0f64, 1);
        norm_attrs.push(&norm_attr);
        let norm_layout = GpuVertexBufferLayout::new(12f64, &norm_attrs);
        norm_layout.set_step_mode(GpuVertexStepMode::Vertex);

        let uv_attrs = Array::new();
        let uv_attr = GpuVertexAttribute::new(GpuVertexFormat::Float32x2, 0f64, 2);
        uv_attrs.push(&uv_attr);
        let uv_layout = GpuVertexBufferLayout::new(8f64, &uv_attrs);
        uv_layout.set_step_mode(GpuVertexStepMode::Vertex);

        let buffers = Array::new();
        buffers.push(&pos_layout);
        buffers.push(&norm_layout);
        buffers.push(&uv_layout);
        vertex_state.set_buffers(&buffers);

        // Fragment state
        let color_target = GpuColorTargetState::new(format);
        let targets = Array::new();
        targets.push(&color_target);

        let fragment_state = GpuFragmentState::new(&shader_module, &targets);
        fragment_state.set_entry_point("fs");

        // Primitive state (default triangle list)
        let primitive_state = GpuPrimitiveState::new();

        let bind_group_layouts = Array::new();
        bind_group_layouts.push(&self.render_layout);

        let pipeline_layout_desc = GpuPipelineLayoutDescriptor::new(&bind_group_layouts);
        let pipeline_layout = self.device.create_pipeline_layout(&pipeline_layout_desc);

        let pipeline_desc = GpuRenderPipelineDescriptor::new(&pipeline_layout, &vertex_state);
        pipeline_desc.set_fragment(&fragment_state);
        pipeline_desc.set_primitive(&primitive_state);
        pipeline_desc.set_label("forward_render_pipeline");

        self.device.create_render_pipeline(&pipeline_desc)
    }

    fn create_camera_bind_group(&self) -> Result<GpuBindGroup, JsValue> {
        let entries = Array::new();

        let binding = GpuBufferBinding::new(&self.camera_buffer);
        let entry = GpuBindGroupEntry::new(0, &binding);
        entries.push(&entry);

        let desc = GpuBindGroupDescriptor::new(&entries, &self.render_layout);
        desc.set_label("camera_bind_group");

        Ok(self.device.create_bind_group(&desc))
    }

    /// store buffers in GMesh and create bind-group for compute usage
    pub fn set_mesh_buffers(
        &mut self,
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

        let gmesh = self.gpu_meshes[idx].get_or_insert_with(GMesh::new);

        gmesh.set_vertex_buffers(
            Some(pos.clone()),
            Some(norm.clone()),
            Some(uv.clone()),
            vertex_count,
        );
        gmesh.set_index_buffer(Some(index.clone()), index_count);

        let entries = Array::new();

        let param_binding = GpuBufferBinding::new(&self.param_buffer);
        entries.push(&GpuBindGroupEntry::new(0, &param_binding));

        let pos_binding = GpuBufferBinding::new(&pos);
        entries.push(&GpuBindGroupEntry::new(1, &pos_binding));

        let norm_binding = GpuBufferBinding::new(&norm);
        entries.push(&GpuBindGroupEntry::new(2, &norm_binding));

        let uv_binding = GpuBufferBinding::new(&uv);
        entries.push(&GpuBindGroupEntry::new(3, &uv_binding));

        let index_binding = GpuBufferBinding::new(&index);
        entries.push(&GpuBindGroupEntry::new(4, &index_binding));

        let bg_desc = GpuBindGroupDescriptor::new(&entries, &self.geometry_layout);
        bg_desc.set_label(&format!("geometry_bind_group_{}", handle.0));

        gmesh.bind_group = Some(self.device.create_bind_group(&bg_desc));
    }

    /// Per-frame render: write camera buffer, create camera bind-group, draw all GMesh entries
    pub fn render_frame(&mut self, proj: &[f32], view: &[f32]) -> Result<(), JsValue> {
        let canvas_ctx = self
            .canvas_context
            .as_ref()
            .ok_or_else(|| JsValue::from_str("Canvas context not set"))?;

        let render_pipeline = self
            .render_pipeline
            .as_ref()
            .ok_or_else(|| JsValue::from_str("Render pipeline not created"))?;

        let camera_bind_group = self
            .camera_bind_group
            .as_ref()
            .ok_or_else(|| JsValue::from_str("Camera bind group not created"))?;

        let mut camera_bytes = [0u8; 128];
        camera_bytes[..64].copy_from_slice(bytemuck::cast_slice(view));
        camera_bytes[64..].copy_from_slice(bytemuck::cast_slice(proj));

        self.queue.write_buffer_with_f64_and_u8_array(
            &self.camera_buffer,
            0.0,
            &Uint8Array::from(&camera_bytes[..]),
        )?;

        // Get current swap chain texture
        let current_texture = canvas_ctx.get_current_texture()?;
        let texture_view = current_texture.create_view()?;

        let encoder = self
            .device
            .create_command_encoder_with_descriptor(&GpuCommandEncoderDescriptor::new());

        let color_attachment = {
            let attachment = GpuRenderPassColorAttachment::new(
                GpuLoadOp::Clear,
                GpuStoreOp::Store,
                &texture_view,
            );

            let clear_color = GpuColorDict::new(0.12, 0.12, 0.12, 1.0);
            attachment.set_clear_value(&clear_color);
            attachment
        };

        let color_attachments = Array::new();
        color_attachments.push(&color_attachment);

        let render_pass_desc = GpuRenderPassDescriptor::new(&color_attachments);
        let render_pass = encoder.begin_render_pass(&render_pass_desc)?;

        render_pass.set_pipeline(render_pipeline);
        render_pass.set_bind_group(0, Some(camera_bind_group));

        for mesh_option in &self.gpu_meshes {
            if let Some(gmesh) = mesh_option {
                if let (Some(pos_buf), Some(norm_buf), Some(uv_buf)) = (
                    &gmesh.position_buffer,
                    &gmesh.normal_buffer,
                    &gmesh.uv_buffer,
                ) {
                    render_pass.set_vertex_buffer(0, Some(pos_buf));
                    render_pass.set_vertex_buffer(1, Some(norm_buf));
                    render_pass.set_vertex_buffer(2, Some(uv_buf));

                    if let Some(index_buffer) = &gmesh.index_buffer {
                        render_pass.set_index_buffer_with_f64_and_f64(
                            index_buffer,
                            GpuIndexFormat::Uint32,
                            0.0,
                            (gmesh.index_count * 4) as f64,
                        );
                        render_pass.draw_indexed(gmesh.index_count);
                    } else {
                        render_pass.draw(gmesh.vertex_count);
                    }
                }
            }
        }

        render_pass.end();

        let command_buffer = encoder.finish();
        let command_buffers = Array::new();
        command_buffers.push(&command_buffer);
        self.queue.submit(&command_buffers);

        Ok(())
    }

    fn build_pipeline_cache(
        device: &GpuDevice,
        geometry_layout: &GpuBindGroupLayout,
    ) -> HashMap<OpCode, GpuComputePipeline> {
        let mut cache = HashMap::new();

        let layouts = Array::new();
        layouts.push(geometry_layout);
        let pl_desc = GpuPipelineLayoutDescriptor::new(&layouts);
        let pipeline_layout = device.create_pipeline_layout(&pl_desc);

        let reg = &*CORE_REGISTRY;

        for shader_def in &reg.shaders {
            if shader_def.layout != ShaderLayoutType::Geometry {
                continue;
            }

            let sm_desc = GpuShaderModuleDescriptor::new(shader_def.source);
            let module = device.create_shader_module(&sm_desc);
            let stage = GpuProgrammableStage::new(&module);
            if let Some(entry) = shader_def.entry_point {
                stage.set_entry_point(entry);
            }

            let cp_desc = GpuComputePipelineDescriptor::new(&pipeline_layout, &stage);
            let pipeline = device.create_compute_pipeline(&cp_desc);

            cache.insert(shader_def.opcode, pipeline);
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

        let array = Uint8Array::from(params);
        self.queue
            .write_buffer_with_u32_and_u8_array(&self.param_buffer, 0, &array)
            .expect("failed to write params buffer");

        let pipeline = match self.pipeline_cache.get(&opcode) {
            Some(p) => p,
            None => {
                web_sys::console::error_1(&format!("Pipeline missing for {:?}", opcode).into());
                return;
            }
        };

        let encoder = self
            .device
            .create_command_encoder_with_descriptor(&GpuCommandEncoderDescriptor::new());
        let pass = encoder.begin_compute_pass_with_descriptor(&GpuComputePassDescriptor::new());

        pass.set_pipeline(pipeline);
        pass.set_bind_group(0, gm.bind_group.as_ref());

        let max_invocations = gm.vertex_count.max(gm.index_count);
        if max_invocations == 0 {
            web_sys::console::error_1(&"Dispatch skipped: zero-sized mesh".into());
            return;
        }

        let workgroups = (max_invocations + 63) / 64;
        pass.dispatch_workgroups(workgroups);

        pass.end();

        let command_buffer = encoder.finish_with_descriptor(&GpuCommandBufferDescriptor::new());
        let commands = Array::new();
        commands.push(&command_buffer);
        self.queue.submit(&commands);
    }
}
