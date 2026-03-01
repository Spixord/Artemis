use crate::core::nodes::gpu::gmesh::GMesh;
use crate::core::nodes::gpu::shader::ShaderLayoutType;
use crate::core::nodes::types::OpCode;
use crate::core::registry::CORE_REGISTRY;
use crate::core::resources::pools::MeshHandle;
use crate::core::shading::shading::ShadingMode;
use crate::core::shading::wgsl::{assemble_shader, mode_needs_group1};
use js_sys::{Array, Uint8Array};
use std::collections::HashMap;
use wasm_bindgen::JsValue;
use web_sys::{
    GpuBindGroup, GpuBindGroupDescriptor, GpuBindGroupEntry, GpuBindGroupLayout,
    GpuBindGroupLayoutDescriptor, GpuBindGroupLayoutEntry, GpuBuffer, GpuBufferBinding,
    GpuBufferBindingLayout, GpuBufferBindingType, GpuBufferDescriptor, GpuCanvasContext,
    GpuColorDict, GpuColorTargetState, GpuCommandBufferDescriptor, GpuCommandEncoderDescriptor,
    GpuCompareFunction, GpuComputePassDescriptor, GpuComputePipeline, GpuComputePipelineDescriptor,
    GpuDepthStencilState, GpuDevice, GpuExtent3dDict, GpuFilterMode, GpuFragmentState,
    GpuIndexFormat, GpuLoadOp, GpuMipmapFilterMode, GpuMultisampleState,
    GpuPipelineLayoutDescriptor, GpuPrimitiveState, GpuProgrammableStage, GpuQueue,
    GpuRenderPassColorAttachment, GpuRenderPassDepthStencilAttachment, GpuRenderPassDescriptor,
    GpuRenderPipeline, GpuRenderPipelineDescriptor, GpuSampler, GpuSamplerBindingLayout,
    GpuSamplerBindingType, GpuSamplerDescriptor, GpuShaderModuleDescriptor, GpuStoreOp,
    GpuTexelCopyBufferLayout, GpuTexelCopyTextureInfo, GpuTexture, GpuTextureAspect,
    GpuTextureBindingLayout, GpuTextureDescriptor, GpuTextureFormat, GpuTextureSampleType,
    GpuTextureView, GpuTextureViewDescriptor, GpuTextureViewDimension, GpuVertexAttribute,
    GpuVertexBufferLayout, GpuVertexFormat, GpuVertexState, GpuVertexStepMode, gpu_buffer_usage,
    gpu_shader_stage, gpu_texture_usage,
};

pub struct GpuContext {
    device: GpuDevice,
    queue: GpuQueue,

    geometry_layout: GpuBindGroupLayout,
    pipeline_cache: HashMap<OpCode, GpuComputePipeline>,
    gpu_meshes: Vec<Option<GMesh>>,
    param_buffer: GpuBuffer,

    camera_layout: GpuBindGroupLayout,
    camera_buffer: GpuBuffer,
    camera_bind_group: Option<GpuBindGroup>,

    // Future modes each get their own layout here.
    matcap_layout: Option<GpuBindGroupLayout>,
    matcap_bind_group: Option<GpuBindGroup>,
    matcap_texture: Option<GpuTexture>,
    matcap_view: Option<GpuTextureView>,
    matcap_sampler: Option<GpuSampler>,

    render_pipelines: HashMap<ShadingMode, GpuRenderPipeline>,
    active_mode: ShadingMode,

    depth_texture: Option<GpuTexture>,
    depth_view: Option<GpuTextureView>,
    swapchain_format: Option<GpuTextureFormat>,
    canvas_context: Option<GpuCanvasContext>,

    sample_count: u32,
    msaa_color_texture: Option<GpuTexture>,
    msaa_color_view: Option<GpuTextureView>,
    msaa_depth_texture: Option<GpuTexture>,
    msaa_depth_view: Option<GpuTextureView>,
}

impl GpuContext {
    pub fn new(device: GpuDevice, queue: GpuQueue) -> Result<Self, JsValue> {
        let geometry_layout = Self::make_geometry_layout(&device)?;
        let pipeline_cache = Self::build_compute_cache(&device, &geometry_layout);
        let camera_layout = Self::make_camera_layout(&device)?;

        let param_buffer = device.create_buffer(&GpuBufferDescriptor::new(
            256.0,
            gpu_buffer_usage::UNIFORM | gpu_buffer_usage::COPY_DST,
        ))?;
        let camera_buffer = device.create_buffer(&GpuBufferDescriptor::new(
            128.0,
            gpu_buffer_usage::UNIFORM | gpu_buffer_usage::COPY_DST,
        ))?;

        Ok(Self {
            device,
            queue,
            geometry_layout,
            pipeline_cache,
            gpu_meshes: Vec::new(),
            param_buffer,
            camera_layout,
            camera_buffer,
            camera_bind_group: None,
            matcap_layout: None,
            matcap_bind_group: None,
            matcap_texture: None,
            matcap_view: None,
            matcap_sampler: None,
            render_pipelines: HashMap::new(),
            active_mode: ShadingMode::default(),
            depth_texture: None,
            depth_view: None,
            swapchain_format: None,
            canvas_context: None,
            sample_count: 4u32,
            msaa_color_texture: None,
            msaa_color_view: None,
            msaa_depth_texture: None,
            msaa_depth_view: None,
        })
    }

    pub fn set_canvas_context(
        &mut self,
        ctx: GpuCanvasContext,
        format: GpuTextureFormat,
        width: u32,
        height: u32,
    ) -> Result<(), JsValue> {
        let size = GpuExtent3dDict::new(width);
        size.set_height(height);
        size.set_depth_or_array_layers(1);

        let depth_tex = self.device.create_texture(&GpuTextureDescriptor::new(
            GpuTextureFormat::Depth24plus,
            &JsValue::from(size),
            gpu_texture_usage::RENDER_ATTACHMENT,
        ))?;
        self.depth_view = Some(depth_tex.create_view()?);
        self.depth_texture = Some(depth_tex);

        if self.sample_count > 1 {
            let size_color_msaa = GpuExtent3dDict::new(width);
            size_color_msaa.set_height(height);
            size_color_msaa.set_depth_or_array_layers(1);

            // MSAA color texture
            let msaa_desc = GpuTextureDescriptor::new(
                format,
                &JsValue::from(size_color_msaa),
                gpu_texture_usage::RENDER_ATTACHMENT,
            );
            msaa_desc.set_label("msaa_color_texture");
            msaa_desc.set_sample_count(self.sample_count);
            let msaa_color = self.device.create_texture(&msaa_desc)?;
            let msaa_color_view = msaa_color.create_view()?;

            let size_depth_msaa = GpuExtent3dDict::new(width);
            size_depth_msaa.set_height(height);
            size_depth_msaa.set_depth_or_array_layers(1);

            // MSAA depth texture
            let msaa_depth_desc = GpuTextureDescriptor::new(
                GpuTextureFormat::Depth24plus,
                &JsValue::from(size_depth_msaa),
                gpu_texture_usage::RENDER_ATTACHMENT,
            );
            msaa_depth_desc.set_sample_count(self.sample_count);
            msaa_depth_desc.set_label("msaa_depth_texture");
            let msaa_depth = self.device.create_texture(&msaa_depth_desc)?;
            let msaa_depth_view = msaa_depth.create_view()?;

            self.msaa_color_texture = Some(msaa_color);
            self.msaa_color_view = Some(msaa_color_view);
            self.msaa_depth_texture = Some(msaa_depth);
            self.msaa_depth_view = Some(msaa_depth_view);
        } else {
            // clear if disabling MSAA
            self.msaa_color_texture = None;
            self.msaa_color_view = None;
            self.msaa_depth_texture = None;
            self.msaa_depth_view = None;
        }

        self.canvas_context = Some(ctx);
        self.swapchain_format = Some(format);

        self.camera_bind_group = Some(self.make_camera_bind_group()?);

        if !mode_needs_group1(self.active_mode) || self.matcap_layout.is_some() {
            self.ensure_pipeline(self.active_mode)?;
        }

        Ok(())
    }

    /// Upload decoded RGBA matcap bytes. Rebuilds group(1) bind group.
    /// Must be called before switching to ShadingMode::Matcap.
    pub fn upload_matcap(&mut self, rgba: &[u8], width: u32, height: u32) -> Result<(), JsValue> {
        let size = GpuExtent3dDict::new(width);
        size.set_height(height);
        size.set_depth_or_array_layers(1);

        let td = GpuTextureDescriptor::new(
            GpuTextureFormat::Rgba8unorm,
            &JsValue::from(size.clone()),
            gpu_texture_usage::TEXTURE_BINDING | gpu_texture_usage::COPY_DST,
        );
        td.set_label("matcap_texture");
        let texture = self.device.create_texture(&td)?;

        let dest = GpuTexelCopyTextureInfo::new(&texture);
        dest.set_aspect(GpuTextureAspect::All);

        let layout = GpuTexelCopyBufferLayout::new();
        layout.set_offset(0.0);
        layout.set_bytes_per_row(width * 4);
        layout.set_rows_per_image(height);
        self.queue
            .write_texture_with_u8_array_and_gpu_extent_3d_dict(
                &dest,
                &Uint8Array::from(rgba),
                &layout,
                &size,
            )?;

        let vd = GpuTextureViewDescriptor::new();
        vd.set_format(GpuTextureFormat::Rgba8unorm);
        vd.set_dimension(GpuTextureViewDimension::N2d);

        let sd = GpuSamplerDescriptor::new();
        sd.set_mag_filter(GpuFilterMode::Linear);
        sd.set_min_filter(GpuFilterMode::Linear);
        sd.set_mipmap_filter(GpuMipmapFilterMode::Linear);

        self.matcap_texture = Some(texture);
        self.matcap_view = Some(
            self.matcap_texture
                .as_ref()
                .unwrap()
                .create_view_with_descriptor(&vd)?,
        );
        self.matcap_sampler = Some(self.device.create_sampler_with_descriptor(&sd));

        if self.matcap_layout.is_none() {
            self.matcap_layout = Some(Self::make_matcap_layout(&self.device)?);
        }
        self.matcap_bind_group = Some(self.make_matcap_bind_group()?);

        // Invalidate cached matcap pipeline so it's rebuilt with the now-available layout
        self.render_pipelines.remove(&ShadingMode::Matcap);

        Ok(())
    }

    /// Switch shading mode at runtime. Compiles the pipeline on first use.
    pub fn set_shading_mode(&mut self, mode: ShadingMode) {
        self.active_mode = mode;
    }

    pub fn render_frame(&mut self, proj: &[f32], view: &[f32]) -> Result<(), JsValue> {
        self.ensure_pipeline(self.active_mode)?;

        let canvas_ctx = self
            .canvas_context
            .as_ref()
            .ok_or_else(|| JsValue::from_str("Canvas context not set"))?;

        let pipeline = self
            .render_pipelines
            .get(&self.active_mode)
            .ok_or_else(|| JsValue::from_str("Pipeline not ready"))?;

        let camera_bg = self
            .camera_bind_group
            .as_ref()
            .ok_or_else(|| JsValue::from_str("Camera bind group missing"))?;

        // Write Camera Buffer
        let mut cam_bytes = [0u8; 128];
        cam_bytes[..64].copy_from_slice(bytemuck::cast_slice(view));
        cam_bytes[64..].copy_from_slice(bytemuck::cast_slice(proj));

        self.queue.write_buffer_with_f64_and_u8_array(
            &self.camera_buffer,
            0.0,
            &Uint8Array::from(&cam_bytes[..]),
        )?;

        let swap_view = canvas_ctx.get_current_texture()?.create_view()?;

        let encoder = self
            .device
            .create_command_encoder_with_descriptor(&GpuCommandEncoderDescriptor::new());

        let color_att = if self.sample_count > 1 {
            let msaa_view = self
                .msaa_color_view
                .as_ref()
                .ok_or_else(|| JsValue::from_str("MSAA color view missing"))?;

            let att =
                GpuRenderPassColorAttachment::new(GpuLoadOp::Clear, GpuStoreOp::Store, msaa_view);

            att.set_resolve_target(&swap_view);
            att
        } else {
            GpuRenderPassColorAttachment::new(GpuLoadOp::Clear, GpuStoreOp::Store, &swap_view)
        };

        color_att.set_clear_value(&GpuColorDict::new(0.0, 0.0, 0.0, 0.0));

        let color_atts = Array::new();
        color_atts.push(&color_att);

        let depth_view = if self.sample_count > 1 {
            self.msaa_depth_view
                .as_ref()
                .ok_or_else(|| JsValue::from_str("MSAA depth view missing"))?
        } else {
            self.depth_view
                .as_ref()
                .ok_or_else(|| JsValue::from_str("Depth view missing"))?
        };

        let depth_att = GpuRenderPassDepthStencilAttachment::new(depth_view);
        depth_att.set_depth_load_op(GpuLoadOp::Clear);
        depth_att.set_depth_store_op(GpuStoreOp::Store);
        depth_att.set_depth_clear_value(1.0);

        let pass_desc = GpuRenderPassDescriptor::new(&color_atts);
        pass_desc.set_depth_stencil_attachment(&depth_att);

        let pass = encoder.begin_render_pass(&pass_desc)?;

        pass.set_pipeline(pipeline);
        pass.set_bind_group(0, Some(camera_bg));

        if mode_needs_group1(self.active_mode) {
            if let Some(bg1) = &self.matcap_bind_group {
                pass.set_bind_group(1, Some(bg1));
            }
        }

        for slot in &self.gpu_meshes {
            let Some(gm) = slot else { continue };

            let (Some(pos), Some(norm), Some(uv)) =
                (&gm.position_buffer, &gm.normal_buffer, &gm.uv_buffer)
            else {
                continue;
            };

            pass.set_vertex_buffer(0, Some(pos));
            pass.set_vertex_buffer(1, Some(norm));
            pass.set_vertex_buffer(2, Some(uv));

            if let Some(idx_buf) = &gm.index_buffer {
                pass.set_index_buffer_with_f64_and_f64(
                    idx_buf,
                    GpuIndexFormat::Uint32,
                    0.0,
                    (gm.index_count * 4) as f64,
                );
                pass.draw_indexed(gm.index_count);
            } else {
                pass.draw(gm.vertex_count);
            }
        }

        pass.end();

        let cmds = Array::new();
        cmds.push(&encoder.finish());
        self.queue.submit(&cmds);

        Ok(())
    }

    fn ensure_pipeline(&mut self, mode: ShadingMode) -> Result<(), JsValue> {
        if self.render_pipelines.contains_key(&mode) {
            return Ok(());
        }
        let format = self
            .swapchain_format
            .ok_or_else(|| JsValue::from_str("set_canvas_context not called yet"))?;
        let pipeline = self.compile_render_pipeline(mode, format)?;
        self.render_pipelines.insert(mode, pipeline);
        Ok(())
    }

    fn compile_render_pipeline(
        &self,
        mode: ShadingMode,
        format: GpuTextureFormat,
    ) -> Result<GpuRenderPipeline, JsValue> {
        let source = assemble_shader(mode);
        let sm_desc = GpuShaderModuleDescriptor::new(&source);
        sm_desc.set_label(&format!("shader_{:?}", mode));
        let module = self.device.create_shader_module(&sm_desc);

        let vs = GpuVertexState::new(&module);
        vs.set_entry_point("vs");
        let buffers = Array::new();
        for (loc, (stride, fmt)) in [
            (0u32, (12f64, GpuVertexFormat::Float32x3)),
            (1, (12f64, GpuVertexFormat::Float32x3)),
            (2, (8f64, GpuVertexFormat::Float32x2)),
        ] {
            let attrs = Array::new();
            attrs.push(&GpuVertexAttribute::new(fmt, 0f64, loc));
            let vbl = GpuVertexBufferLayout::new(stride, &attrs);
            vbl.set_step_mode(GpuVertexStepMode::Vertex);
            buffers.push(&vbl);
        }
        vs.set_buffers(&buffers);

        let targets = Array::new();
        targets.push(&GpuColorTargetState::new(format));
        let fs = GpuFragmentState::new(&module, &targets);
        fs.set_entry_point("fs");

        let depth = GpuDepthStencilState::new(GpuTextureFormat::Depth24plus);
        depth.set_depth_write_enabled(true);
        depth.set_depth_compare(GpuCompareFunction::Less);

        let bgls = Array::new();
        bgls.push(&self.camera_layout);
        if mode_needs_group1(mode) {
            let matcap_layout = self.matcap_layout.as_ref().ok_or_else(|| {
                JsValue::from_str("Matcap pipeline requires upload_matcap() first")
            })?;
            bgls.push(matcap_layout);
        }
        let pl = self
            .device
            .create_pipeline_layout(&GpuPipelineLayoutDescriptor::new(&bgls));

        let desc = GpuRenderPipelineDescriptor::new(&pl, &vs);

        let multisample = GpuMultisampleState::new();
        multisample.set_count(self.sample_count);
        desc.set_multisample(&multisample);

        desc.set_fragment(&fs);
        desc.set_primitive(&GpuPrimitiveState::new());
        desc.set_depth_stencil(&depth);
        desc.set_label(&format!("render_pipeline_{:?}", mode));

        self.device.create_render_pipeline(&desc)
    }

    fn make_camera_layout(device: &GpuDevice) -> Result<GpuBindGroupLayout, JsValue> {
        let entries = Array::new();
        let e =
            GpuBindGroupLayoutEntry::new(0, gpu_shader_stage::VERTEX | gpu_shader_stage::FRAGMENT);
        let bl = GpuBufferBindingLayout::new();
        bl.set_type(GpuBufferBindingType::Uniform);
        e.set_buffer(&bl);
        entries.push(&e);
        let desc = GpuBindGroupLayoutDescriptor::new(&entries);
        desc.set_label("camera_layout");
        device.create_bind_group_layout(&desc)
    }

    fn make_matcap_layout(device: &GpuDevice) -> Result<GpuBindGroupLayout, JsValue> {
        let entries = Array::new();
        {
            let e = GpuBindGroupLayoutEntry::new(0, gpu_shader_stage::FRAGMENT);
            let tl = GpuTextureBindingLayout::new();
            tl.set_sample_type(GpuTextureSampleType::Float);
            tl.set_view_dimension(GpuTextureViewDimension::N2d);
            e.set_texture(&tl);
            entries.push(&e);
        }
        {
            let e = GpuBindGroupLayoutEntry::new(1, gpu_shader_stage::FRAGMENT);
            let sl = GpuSamplerBindingLayout::new();
            sl.set_type(GpuSamplerBindingType::Filtering);
            e.set_sampler(&sl);
            entries.push(&e);
        }
        let desc = GpuBindGroupLayoutDescriptor::new(&entries);
        desc.set_label("matcap_layout");
        device.create_bind_group_layout(&desc)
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

    fn make_camera_bind_group(&self) -> Result<GpuBindGroup, JsValue> {
        let entries = Array::new();
        entries.push(&GpuBindGroupEntry::new(
            0,
            &GpuBufferBinding::new(&self.camera_buffer),
        ));
        let desc = GpuBindGroupDescriptor::new(&entries, &self.camera_layout);
        desc.set_label("camera_bind_group");
        Ok(self.device.create_bind_group(&desc))
    }

    fn make_matcap_bind_group(&self) -> Result<GpuBindGroup, JsValue> {
        let view = self
            .matcap_view
            .as_ref()
            .ok_or_else(|| JsValue::from_str("no matcap view"))?;
        let sampler = self
            .matcap_sampler
            .as_ref()
            .ok_or_else(|| JsValue::from_str("no matcap sampler"))?;
        let layout = self
            .matcap_layout
            .as_ref()
            .ok_or_else(|| JsValue::from_str("no matcap layout"))?;
        let entries = Array::new();
        entries.push(&GpuBindGroupEntry::new(0, view));
        entries.push(&GpuBindGroupEntry::new(1, sampler));
        let desc = GpuBindGroupDescriptor::new(&entries, layout);
        desc.set_label("matcap_bind_group");
        Ok(self.device.create_bind_group(&desc))
    }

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

        let bg_desc = GpuBindGroupDescriptor::new(&entries, &self.geometry_layout);
        bg_desc.set_label(&format!("geometry_bind_group_{}", handle.0));
        gm.bind_group = Some(self.device.create_bind_group(&bg_desc));
    }

    pub fn dispatch_geometry(&self, opcode: OpCode, params: &[u8], handle: MeshHandle) {
        let gm = match self
            .gpu_meshes
            .get(handle.0 as usize)
            .and_then(|o| o.as_ref())
        {
            Some(m) if m.bind_group.is_some() => m,
            _ => {
                web_sys::console::error_1(&"GMesh or BindGroup missing".into());
                return;
            }
        };
        self.queue
            .write_buffer_with_u32_and_u8_array(&self.param_buffer, 0, &Uint8Array::from(params))
            .expect("failed to write params");
        let pipeline = match self.pipeline_cache.get(&opcode) {
            Some(p) => p,
            None => {
                web_sys::console::error_1(
                    &format!("Compute pipeline missing: {:?}", opcode).into(),
                );
                return;
            }
        };
        let encoder = self
            .device
            .create_command_encoder_with_descriptor(&GpuCommandEncoderDescriptor::new());
        let pass = encoder.begin_compute_pass_with_descriptor(&GpuComputePassDescriptor::new());
        pass.set_pipeline(pipeline);
        pass.set_bind_group(0, gm.bind_group.as_ref());
        let n = gm.vertex_count.max(gm.index_count);
        if n == 0 {
            web_sys::console::error_1(&"Dispatch skipped: zero-sized mesh".into());
            return;
        }
        pass.dispatch_workgroups((n + 63) / 64);
        pass.end();
        let cmds = Array::new();
        cmds.push(&encoder.finish_with_descriptor(&GpuCommandBufferDescriptor::new()));
        self.queue.submit(&cmds);
    }

    fn build_compute_cache(
        device: &GpuDevice,
        geometry_layout: &GpuBindGroupLayout,
    ) -> HashMap<OpCode, GpuComputePipeline> {
        let mut cache = HashMap::new();
        let layouts = Array::new();
        layouts.push(geometry_layout);
        let pl = device.create_pipeline_layout(&GpuPipelineLayoutDescriptor::new(&layouts));
        for def in &CORE_REGISTRY.shaders {
            if def.layout != ShaderLayoutType::Geometry {
                continue;
            }
            let sm = GpuShaderModuleDescriptor::new(def.source);
            let module = device.create_shader_module(&sm);
            let stage = GpuProgrammableStage::new(&module);
            if let Some(ep) = def.entry_point {
                stage.set_entry_point(ep);
            }
            cache.insert(
                def.opcode,
                device.create_compute_pipeline(&GpuComputePipelineDescriptor::new(&pl, &stage)),
            );
        }
        cache
    }
}
