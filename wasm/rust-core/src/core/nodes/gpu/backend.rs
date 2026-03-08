use crate::core::nodes::gpu::gmesh::{Aabb, GMesh};
use crate::core::nodes::gpu::shader::ShaderLayoutType;
use crate::core::nodes::types::OpCode;
use crate::core::registry::CORE_REGISTRY;
use crate::core::resources::pools::MeshHandle;
use crate::core::shading::shading::ShadingMode;
use crate::core::shading::wgsl::{WGSL_COMMON, assemble_shader, mode_needs_group1};
use glam::{Mat4, Vec3A, Vec4Swizzles};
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

fn align256(x: u32) -> u32 {
    (x + 255) & !255
}

fn unproject_ray(ndc_x: f32, ndc_y: f32, inv_view_proj: &Mat4) -> (Vec3A, Vec3A) {
    let get_world_point = |ndc_z: f32| -> Vec3A {
        let pos = *inv_view_proj * glam::Vec4::new(ndc_x, ndc_y, ndc_z, 1.0);
        // Perspective divide and convert to Vec3A
        (pos.xyz() / pos.w).into()
    };

    let near_pt = get_world_point(0.0);
    let far_pt = get_world_point(1.0);
    let direction = (far_pt - near_pt).normalize();

    (near_pt, direction)
}

/// Slab-method AABB ray test. Returns closest positive t or None.
fn ray_aabb(origin: Vec3A, dir: Vec3A, aabb: &Aabb) -> Option<f32> {
    let inv = dir.recip(); // component-wise 1/dir

    let t0 = (aabb.min - origin) * inv;
    let t1 = (aabb.max - origin) * inv;

    let t_min = t0.min(t1).max_element(); // enter time
    let t_max = t0.max(t1).min_element(); // exit time

    if t_max >= t_min && t_max >= 0.0 {
        Some(if t_min >= 0.0 { t_min } else { t_max })
    } else {
        None
    }
}

/// Pack view and proj matrices into the 128-byte camera uniform.
fn pack_camera_uniform(view: Mat4, proj: Mat4) -> [u8; 128] {
    let mut buf = [0u8; 128];
    buf[..64].copy_from_slice(bytemuck::bytes_of(&view.to_cols_array()));
    buf[64..].copy_from_slice(bytemuck::bytes_of(&proj.to_cols_array()));
    buf
}

/// Build a 3-entry vertex buffer layout array (pos/norm/uv) for render pipelines.
fn make_vertex_buffer_layouts() -> Array {
    let layouts = Array::new();
    for (loc, stride, fmt) in [
        (0u32, 12f64, GpuVertexFormat::Float32x3),
        (1, 12f64, GpuVertexFormat::Float32x3),
        (2, 8f64, GpuVertexFormat::Float32x2),
    ] {
        let attrs = Array::new();
        attrs.push(&GpuVertexAttribute::new(fmt, 0f64, loc));
        let vbl = GpuVertexBufferLayout::new(stride, &attrs);
        vbl.set_step_mode(GpuVertexStepMode::Vertex);
        layouts.push(&vbl);
    }
    layouts
}

/// Create an Extent3D for a 2-D texture
fn extent2d(width: u32, height: u32) -> GpuExtent3dDict {
    let e = GpuExtent3dDict::new(width);
    e.set_height(height);
    e.set_depth_or_array_layers(1);
    e
}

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

    canvas_width: u32,
    canvas_height: u32,

    sample_count: u32,
    msaa_color_texture: Option<GpuTexture>,
    msaa_color_view: Option<GpuTextureView>,
    msaa_depth_texture: Option<GpuTexture>,
    msaa_depth_view: Option<GpuTextureView>,

    selected_handle: Option<usize>,

    mask_texture: Option<GpuTexture>,
    mask_view: Option<GpuTextureView>,
    mask_pipeline: Option<GpuRenderPipeline>,
    mask_width: u32,
    mask_height: u32,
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
            canvas_width: 0,
            canvas_height: 0,
            sample_count: 4u32,
            msaa_color_texture: None,
            msaa_color_view: None,
            msaa_depth_texture: None,
            msaa_depth_view: None,
            selected_handle: None,
            mask_texture: None,
            mask_view: None,
            mask_pipeline: None,
            mask_width: 0,
            mask_height: 0,
        })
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

        let desc = GpuBindGroupDescriptor::new(&entries, &self.geometry_layout);
        desc.set_label(&format!("geometry_bg_{}", handle.0));
        gm.bind_group = Some(self.device.create_bind_group(&desc));
    }

    pub fn set_mesh_aabb(&mut self, handle: MeshHandle, aabb: Aabb) {
        if let Some(Some(gm)) = self.gpu_meshes.get_mut(handle.0 as usize) {
            gm.aabb = Some(aabb);
        }
    }

    pub fn pick_object(&self, ndc_x: f32, ndc_y: f32, proj: &[f32; 16], view: &[f32; 16]) -> u32 {
        let proj_m = Mat4::from_cols_array(proj);
        let view_m = Mat4::from_cols_array(view);

        let inv_vp = (proj_m * view_m).inverse();

        // Get camera pos and ray direction
        let origin = view_m.inverse().w_axis.xyz().into();

        let (_, dir) = unproject_ray(ndc_x, ndc_y, &inv_vp);

        let mut closest_t = f32::MAX;
        let mut closest: u32 = 0;

        for (idx, slot) in self.gpu_meshes.iter().enumerate() {
            web_sys::console::log_1(&format!("Mesh index: {}", idx).into());
            let Some(gm) = slot else { continue };
            let Some(aabb) = &gm.aabb else { continue };

            web_sys::console::log_1(&"aabb exists".to_string().into());

            if let Some(t) = ray_aabb(origin, dir, aabb) {
                if t < closest_t {
                    closest_t = t;
                    closest = (idx + 1) as u32;
                }
            }
        }

        web_sys::console::log_1(&format!("Selected: {}", closest).into());
        closest
    }

    pub fn set_selected_handle(&mut self, handle: Option<usize>) {
        self.selected_handle = handle;
    }
    pub fn get_selected_handle(&self) -> Option<usize> {
        self.selected_handle
    }

    pub fn set_canvas_context(
        &mut self,
        ctx: GpuCanvasContext,
        format: GpuTextureFormat,
        width: u32,
        height: u32,
    ) -> Result<(), JsValue> {
        let depth_tex = self.device.create_texture(&{
            let d = GpuTextureDescriptor::new(
                GpuTextureFormat::Depth24plus,
                &JsValue::from(extent2d(width, height)),
                gpu_texture_usage::RENDER_ATTACHMENT,
            );
            d.set_label("depth_texture");
            d
        })?;
        self.depth_view = Some(depth_tex.create_view()?);
        self.depth_texture = Some(depth_tex);

        if self.sample_count > 1 {
            // MSAA colour
            let mcd = GpuTextureDescriptor::new(
                format,
                &JsValue::from(extent2d(width, height)),
                gpu_texture_usage::RENDER_ATTACHMENT,
            );
            mcd.set_sample_count(self.sample_count);
            mcd.set_label("msaa_color");
            let mc = self.device.create_texture(&mcd)?;
            self.msaa_color_view = Some(mc.create_view()?);
            self.msaa_color_texture = Some(mc);

            // MSAA depth
            let mdd = GpuTextureDescriptor::new(
                GpuTextureFormat::Depth24plus,
                &JsValue::from(extent2d(width, height)),
                gpu_texture_usage::RENDER_ATTACHMENT,
            );
            mdd.set_sample_count(self.sample_count);
            mdd.set_label("msaa_depth");
            let md = self.device.create_texture(&mdd)?;
            self.msaa_depth_view = Some(md.create_view()?);
            self.msaa_depth_texture = Some(md);
        } else {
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

        self.canvas_width = width;
        self.canvas_height = height;

        Ok(())
    }

    /// Upload decoded RGBA matcap bytes. Rebuilds group(1) bind group.
    /// Must be called before switching to ShadingMode::Matcap.
    pub fn upload_matcap(&mut self, rgba: &[u8], width: u32, height: u32) -> Result<(), JsValue> {
        let td = GpuTextureDescriptor::new(
            GpuTextureFormat::Rgba8unorm,
            &JsValue::from(extent2d(width, height)),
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
                &extent2d(width, height),
            )?;

        let vd = GpuTextureViewDescriptor::new();
        vd.set_format(GpuTextureFormat::Rgba8unorm);
        vd.set_dimension(GpuTextureViewDimension::N2d);

        let sd = GpuSamplerDescriptor::new();
        sd.set_mag_filter(GpuFilterMode::Linear);
        sd.set_min_filter(GpuFilterMode::Linear);
        sd.set_mipmap_filter(GpuMipmapFilterMode::Linear);

        self.matcap_view = Some(texture.create_view_with_descriptor(&vd)?);
        self.matcap_sampler = Some(self.device.create_sampler_with_descriptor(&sd));
        self.matcap_texture = Some(texture);

        if self.matcap_layout.is_none() {
            self.matcap_layout = Some(Self::make_matcap_layout(&self.device)?);
        }
        self.matcap_bind_group = Some(self.make_matcap_bind_group()?);
        self.render_pipelines.remove(&ShadingMode::Matcap);
        Ok(())
    }

    /// Switch shading mode at runtime. Compiles the pipeline on first use.
    pub fn set_shading_mode(&mut self, mode: ShadingMode) {
        self.active_mode = mode;
    }

    pub fn get_mask_texture(&self) -> Option<GpuTexture> {
        self.mask_texture.clone()
    }

    pub fn resize_mask(&mut self, width: u32, height: u32) -> Result<(), JsValue> {
        if self.mask_width == width && self.mask_height == height && self.mask_texture.is_some() {
            return Ok(());
        }
        self.mask_width = width;
        self.mask_height = height;

        let td = GpuTextureDescriptor::new(
            GpuTextureFormat::R8unorm,
            &JsValue::from(extent2d(width, height)),
            gpu_texture_usage::RENDER_ATTACHMENT | gpu_texture_usage::TEXTURE_BINDING,
        );
        td.set_label("selection_mask");
        let tex = self.device.create_texture(&td)?;
        self.mask_view = Some(tex.create_view()?);
        self.mask_texture = Some(tex);

        let row_pitch = align256(width);
        let sb = GpuBufferDescriptor::new(
            (row_pitch * height) as f64,
            gpu_buffer_usage::COPY_DST | gpu_buffer_usage::MAP_READ,
        );
        sb.set_label("mask_staging");

        self.ensure_mask_pipeline()
    }

    fn ensure_mask_pipeline(&mut self) -> Result<(), JsValue> {
        if self.mask_pipeline.is_some() {
            return Ok(());
        }

        let wgsl = format!(
            "{}\nstruct VSIn {{ @location(0) pos: vec3<f32>, @location(1) norm: vec3<f32>, @location(2) uv: vec2<f32> }}\n\
             @vertex fn vs(in: VSIn) -> @builtin(position) vec4<f32> {{\n\
                 return camera.proj * camera.view * vec4<f32>(in.pos, 1.0);\n}}\n\
             @fragment fn fs() -> @location(0) f32 {{ return 1.0; }}",
            WGSL_COMMON
        );

        let sm = GpuShaderModuleDescriptor::new(&wgsl);
        sm.set_label("mask_shader");
        let module = self.device.create_shader_module(&sm);

        let vs = GpuVertexState::new(&module);
        vs.set_entry_point("vs");
        vs.set_buffers(&make_vertex_buffer_layouts());

        let targets = Array::new();
        targets.push(&GpuColorTargetState::new(GpuTextureFormat::R8unorm));
        let fs = GpuFragmentState::new(&module, &targets);
        fs.set_entry_point("fs");

        let bgls = Array::new();
        bgls.push(&self.camera_layout);
        let pl = self
            .device
            .create_pipeline_layout(&GpuPipelineLayoutDescriptor::new(&bgls));

        let desc = GpuRenderPipelineDescriptor::new(&pl, &vs);
        desc.set_fragment(&fs);
        desc.set_primitive(&GpuPrimitiveState::new());
        desc.set_label("mask_pipeline");
        self.mask_pipeline = Some(self.device.create_render_pipeline(&desc)?);
        Ok(())
    }

    pub fn encode_mask_pass(&self, encoder: &web_sys::GpuCommandEncoder) -> Result<(), JsValue> {
        let handle = match self.selected_handle {
            Some(h) => h,
            None => return Ok(()),
        };
        let mask_view = match &self.mask_view {
            Some(v) => v,
            None => return Ok(()),
        };
        let pipeline = match &self.mask_pipeline {
            Some(p) => p,
            None => return Ok(()),
        };
        let camera_bg = match &self.camera_bind_group {
            Some(b) => b,
            None => return Ok(()),
        };
        let gm = match self.gpu_meshes.get(handle).and_then(|o| o.as_ref()) {
            Some(m) => m,
            None => return Ok(()),
        };
        let (pos, norm, uv, idx_buf) = match (
            &gm.position_buffer,
            &gm.normal_buffer,
            &gm.uv_buffer,
            &gm.index_buffer,
        ) {
            (Some(p), Some(n), Some(u), Some(i)) => (p, n, u, i),
            _ => return Ok(()),
        };

        let color_att =
            GpuRenderPassColorAttachment::new(GpuLoadOp::Clear, GpuStoreOp::Store, mask_view);
        color_att.set_clear_value(&GpuColorDict::new(0.0, 0.0, 0.0, 1.0));
        let color_atts = Array::new();
        color_atts.push(&color_att);

        let pass_desc = GpuRenderPassDescriptor::new(&color_atts);
        pass_desc.set_label("mask_pass");
        let pass = encoder.begin_render_pass(&pass_desc)?;
        pass.set_pipeline(pipeline);
        pass.set_bind_group(0, Some(camera_bg));
        pass.set_vertex_buffer(0, Some(pos));
        pass.set_vertex_buffer(1, Some(norm));
        pass.set_vertex_buffer(2, Some(uv));
        pass.set_index_buffer_with_f64_and_f64(
            idx_buf,
            GpuIndexFormat::Uint32,
            0.0,
            (gm.index_count * 4) as f64,
        );
        pass.draw_indexed(gm.index_count);
        pass.end();

        Ok(())
    }

    pub fn get_mask_size(&self) -> (u32, u32) {
        (self.mask_width, self.mask_height)
    }

    pub fn render_frame(&mut self, proj: &[f32; 16], view: &[f32; 16]) -> Result<(), JsValue> {
        self.ensure_pipeline(self.active_mode)?;

        let canvas_ctx = self
            .canvas_context
            .as_ref()
            .ok_or_else(|| JsValue::from_str("canvas context not set"))?;
        let pipeline = self
            .render_pipelines
            .get(&self.active_mode)
            .ok_or_else(|| JsValue::from_str("pipeline not ready"))?;
        let camera_bg = self
            .camera_bind_group
            .as_ref()
            .ok_or_else(|| JsValue::from_str("camera bind group missing"))?;

        let cam = pack_camera_uniform(Mat4::from_cols_array(view), Mat4::from_cols_array(proj));
        self.queue.write_buffer_with_f64_and_u8_array(
            &self.camera_buffer,
            0.0,
            &Uint8Array::from(cam.as_slice()),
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
                .ok_or_else(|| JsValue::from_str("depth view missing"))?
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

        self.encode_mask_pass(&encoder)?;

        let cmds = Array::new();
        cmds.push(&encoder.finish());
        self.queue.submit(&cmds);

        Ok(())
    }

    pub fn on_resize(&mut self, width: u32, height: u32) -> Result<(), JsValue> {
        if width == self.canvas_width && height == self.canvas_height {
            return Ok(());
        }
        self.canvas_width = width;
        self.canvas_height = height;

        // Rebuild depth texture
        let depth_tex = self.device.create_texture(&{
            let d = GpuTextureDescriptor::new(
                GpuTextureFormat::Depth24plus,
                &JsValue::from(extent2d(width, height)),
                gpu_texture_usage::RENDER_ATTACHMENT,
            );
            d.set_label("depth_texture");
            d
        })?;
        self.depth_view = Some(depth_tex.create_view()?);
        self.depth_texture = Some(depth_tex);

        if self.sample_count > 1 {
            let mcd = GpuTextureDescriptor::new(
                self.swapchain_format
                    .unwrap_or(GpuTextureFormat::Bgra8unorm),
                &JsValue::from(extent2d(width, height)),
                gpu_texture_usage::RENDER_ATTACHMENT,
            );
            mcd.set_sample_count(self.sample_count);
            mcd.set_label("msaa_color");
            let mc = self.device.create_texture(&mcd)?;
            self.msaa_color_view = Some(mc.create_view()?);
            self.msaa_color_texture = Some(mc);

            let mdd = GpuTextureDescriptor::new(
                GpuTextureFormat::Depth24plus,
                &JsValue::from(extent2d(width, height)),
                gpu_texture_usage::RENDER_ATTACHMENT,
            );
            mdd.set_sample_count(self.sample_count);
            mdd.set_label("msaa_depth");
            let md = self.device.create_texture(&mdd)?;
            self.msaa_depth_view = Some(md.create_view()?);
            self.msaa_depth_texture = Some(md);
        }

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
        let sm_desc = GpuShaderModuleDescriptor::new(&assemble_shader(mode));
        sm_desc.set_label(&format!("shader_{:?}", mode));
        let module = self.device.create_shader_module(&sm_desc);

        let vs = GpuVertexState::new(&module);
        vs.set_entry_point("vs");
        vs.set_buffers(&make_vertex_buffer_layouts());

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
            bgls.push(
                self.matcap_layout
                    .as_ref()
                    .ok_or_else(|| JsValue::from_str("upload_matcap() required for matcap mode"))?,
            );
        }
        let pl = self
            .device
            .create_pipeline_layout(&GpuPipelineLayoutDescriptor::new(&bgls));

        let desc = GpuRenderPipelineDescriptor::new(&pl, &vs);
        let ms = GpuMultisampleState::new();
        ms.set_count(self.sample_count);
        desc.set_multisample(&ms);
        desc.set_fragment(&fs);
        desc.set_primitive(&GpuPrimitiveState::new());
        desc.set_depth_stencil(&depth);
        desc.set_label(&format!("render_pipeline_{:?}", mode));
        self.device.create_render_pipeline(&desc)
    }

    fn make_camera_layout(device: &GpuDevice) -> Result<GpuBindGroupLayout, JsValue> {
        let e =
            GpuBindGroupLayoutEntry::new(0, gpu_shader_stage::VERTEX | gpu_shader_stage::FRAGMENT);
        let bl = GpuBufferBindingLayout::new();
        bl.set_type(GpuBufferBindingType::Uniform);
        e.set_buffer(&bl);

        let entries = Array::new();
        entries.push(&e);

        let desc = GpuBindGroupLayoutDescriptor::new(&entries);
        desc.set_label("camera_layout");
        device.create_bind_group_layout(&desc)
    }

    fn make_matcap_layout(device: &GpuDevice) -> Result<GpuBindGroupLayout, JsValue> {
        let entries = Array::new();

        let et = GpuBindGroupLayoutEntry::new(0, gpu_shader_stage::FRAGMENT);
        let tl = GpuTextureBindingLayout::new();
        tl.set_sample_type(GpuTextureSampleType::Float);
        tl.set_view_dimension(GpuTextureViewDimension::N2d);
        et.set_texture(&tl);
        entries.push(&et);

        let es = GpuBindGroupLayoutEntry::new(1, gpu_shader_stage::FRAGMENT);
        let sl = GpuSamplerBindingLayout::new();
        sl.set_type(GpuSamplerBindingType::Filtering);
        es.set_sampler(&sl);
        entries.push(&es);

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
        desc.set_label("camera_bg");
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
        desc.set_label("matcap_bg");
        Ok(self.device.create_bind_group(&desc))
    }

    pub fn dispatch_geometry(&self, opcode: OpCode, params: &[u8], handle: MeshHandle) {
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

        self.queue
            .write_buffer_with_u32_and_u8_array(&self.param_buffer, 0, &Uint8Array::from(params))
            .expect("write params");

        let n = gm.vertex_count.max(gm.index_count);
        if n == 0 {
            web_sys::console::warn_1(&"dispatch_geometry: zero-sized mesh".into());
            return;
        }

        let encoder = self
            .device
            .create_command_encoder_with_descriptor(&GpuCommandEncoderDescriptor::new());
        let pass = encoder.begin_compute_pass_with_descriptor(&GpuComputePassDescriptor::new());
        pass.set_pipeline(pipeline);
        pass.set_bind_group(0, gm.bind_group.as_ref());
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
}
