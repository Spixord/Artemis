use crate::core::mesh::Mesh;
use crate::core::nodes::gpu::gmesh::{Aabb, GMesh};
use crate::core::nodes::gpu::shader::ShaderLayoutType;
use crate::core::nodes::gpu::shaders::outline::{
    COMPOSITE_WGSL, JFA_INIT_WGSL, JFA_STEP_WGSL, MASK_WGSL,
};
use crate::core::nodes::types::OpCode;
use crate::core::overlay::pick_state::{GpuPickPipelines, GpuPickState};
use crate::core::overlay::render::{
    OverlayPipelines, ensure_gpu_buffers, make_topo_bind_group, render_overlay, write_selection,
};
use crate::core::overlay::state::{OverlayCpuData, OverlayHandle, OverlayMode};
use crate::core::registry::CORE_REGISTRY;
use crate::core::resources::pools::MeshHandle;
use crate::core::shading::shading::ShadingMode;
use crate::core::shading::wgsl::{assemble_shader, mode_needs_group1};
use glam::{Mat4, Vec3A, Vec4Swizzles};
use js_sys::{Array, Promise, Uint8Array};
use std::collections::HashMap;
use wasm_bindgen::JsValue;
use web_sys::{
    GpuBindGroup, GpuBindGroupDescriptor, GpuBindGroupEntry, GpuBindGroupLayout,
    GpuBindGroupLayoutDescriptor, GpuBindGroupLayoutEntry, GpuBlendComponent, GpuBlendFactor,
    GpuBlendOperation, GpuBlendState, GpuBuffer, GpuBufferBinding, GpuBufferBindingLayout,
    GpuBufferBindingType, GpuBufferDescriptor, GpuCanvasContext, GpuColorDict, GpuColorTargetState,
    GpuCommandBufferDescriptor, GpuCommandEncoderDescriptor, GpuCompareFunction,
    GpuComputePassDescriptor, GpuComputePipeline, GpuComputePipelineDescriptor,
    GpuDepthStencilState, GpuDevice, GpuExtent3dDict, GpuFilterMode, GpuFragmentState,
    GpuIndexFormat, GpuLoadOp, GpuMipmapFilterMode, GpuMultisampleState,
    GpuPipelineLayoutDescriptor, GpuPrimitiveState, GpuProgrammableStage, GpuQueue,
    GpuRenderPassColorAttachment, GpuRenderPassDepthStencilAttachment, GpuRenderPassDescriptor,
    GpuRenderPipeline, GpuRenderPipelineDescriptor, GpuSampler, GpuSamplerBindingLayout,
    GpuSamplerBindingType, GpuSamplerDescriptor, GpuShaderModuleDescriptor,
    GpuStorageTextureAccess, GpuStorageTextureBindingLayout, GpuStoreOp, GpuTexelCopyBufferLayout,
    GpuTexelCopyTextureInfo, GpuTexture, GpuTextureAspect, GpuTextureBindingLayout,
    GpuTextureDescriptor, GpuTextureFormat, GpuTextureSampleType, GpuTextureView,
    GpuTextureViewDescriptor, GpuTextureViewDimension, GpuVertexAttribute, GpuVertexBufferLayout,
    GpuVertexFormat, GpuVertexState, GpuVertexStepMode, gpu_buffer_usage, gpu_shader_stage,
    gpu_texture_usage,
};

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
fn pack_camera_uniform(view: Mat4, proj: Mat4, width: f32, height: f32) -> [u8; 144] {
    let mut buf = [0u8; 144];
    buf[..64].copy_from_slice(bytemuck::bytes_of(&view.to_cols_array()));
    buf[64..128].copy_from_slice(bytemuck::bytes_of(&proj.to_cols_array()));
    buf[128..136].copy_from_slice(bytemuck::bytes_of(&[width, height]));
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
    active_overlay_handle: Option<usize>,

    outline_params_buffer: Option<GpuBuffer>,
    outline_color: [f32; 4],
    outline_px: f32,

    mask_texture: Option<GpuTexture>,
    mask_view: Option<GpuTextureView>,
    mask_pipeline: Option<GpuRenderPipeline>,

    jfa_textures: [Option<GpuTexture>; 2],
    jfa_views: [Option<GpuTextureView>; 2],
    jfa_init_pipeline: Option<GpuComputePipeline>,
    jfa_step_pipeline: Option<GpuComputePipeline>,
    jfa_step_buffer: Option<GpuBuffer>,

    composite_pipeline: Option<GpuRenderPipeline>,
    composite_sampler: Option<GpuSampler>,

    jfa_init_layout: Option<GpuBindGroupLayout>,
    jfa_init_bind_group: Option<GpuBindGroup>,

    jfa_step_layout: Option<GpuBindGroupLayout>,
    jfa_step_bind_groups: [Option<GpuBindGroup>; 2],

    composite_layout: Option<GpuBindGroupLayout>,
    composite_bind_group: Option<GpuBindGroup>,

    _jfa_result_slot: usize,

    overlay_pipelines: Option<OverlayPipelines>,
    overlay_handles: Vec<Option<OverlayHandle>>,
    gpu_pick_pipelines: Option<GpuPickPipelines>,

    edit_mode: bool,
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
            144.0,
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
            active_overlay_handle: None,
            outline_params_buffer: None,
            outline_color: [0.4, 0.631, 1.0, 1.0],
            outline_px: 0.0,
            mask_texture: None,
            mask_view: None,
            mask_pipeline: None,
            jfa_textures: [None, None],
            jfa_views: [None, None],
            jfa_init_pipeline: None,
            jfa_step_pipeline: None,
            jfa_step_buffer: None,
            composite_pipeline: None,
            composite_sampler: None,
            jfa_init_layout: None,
            jfa_init_bind_group: None,
            jfa_step_layout: None,
            jfa_step_bind_groups: [None, None],
            composite_layout: None,
            composite_bind_group: None,
            _jfa_result_slot: 0,
            overlay_pipelines: None,
            overlay_handles: Vec::new(),
            gpu_pick_pipelines: None,
            edit_mode: false,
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
        let mut closest: u32 = u32::MAX;

        for (idx, slot) in self.gpu_meshes.iter().enumerate() {
            let Some(gm) = slot else { continue };
            let Some(aabb) = &gm.aabb else { continue };

            if let Some(t) = ray_aabb(origin, dir, aabb) {
                if t < closest_t {
                    closest_t = t;
                    closest = idx as u32;
                }
            }
        }

        closest
    }

    pub fn set_selected_handle(&mut self, handle: Option<usize>) {
        self.selected_handle = handle;
    }
    pub fn get_selected_handle(&self) -> Option<usize> {
        self.selected_handle
    }

    fn recreate_canvas_targets(&mut self, width: u32, height: u32) -> Result<(), JsValue> {
        if width == 0 || height == 0 {
            return Ok(());
        }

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
            let format = self
                .swapchain_format
                .ok_or_else(|| JsValue::from_str("swapchain format not set"))?;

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

        self.canvas_width = width;
        self.canvas_height = height;

        Ok(())
    }

    pub fn set_canvas_context(
        &mut self,
        ctx: GpuCanvasContext,
        format: GpuTextureFormat,
        width: u32,
        height: u32,
    ) -> Result<(), JsValue> {
        self.canvas_context = Some(ctx);
        self.swapchain_format = Some(format);

        self.recreate_canvas_targets(width, height)?;
        self.camera_bind_group = Some(self.make_camera_bind_group()?);

        if !mode_needs_group1(self.active_mode) || self.matcap_layout.is_some() {
            self.ensure_pipeline(self.active_mode)?;
        }

        Ok(())
    }

    pub fn on_canvas_resize(&mut self, width: u32, height: u32) -> Result<(), JsValue> {
        self.recreate_canvas_targets(width, height)?;

        // Force outline resources to be recreated for the new size
        self.mask_texture = None;
        self.mask_view = None;
        self.jfa_textures = [None, None];
        self.jfa_views = [None, None];

        self.jfa_init_bind_group = None;
        self.jfa_step_bind_groups = [None, None];
        self.composite_bind_group = None;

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

    pub fn set_edit_mode(&mut self, active: bool) {
        self.edit_mode = active;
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

        let cam = pack_camera_uniform(
            Mat4::from_cols_array(view),
            Mat4::from_cols_array(proj),
            self.canvas_width as f32,
            self.canvas_height as f32,
        );
        self.queue.write_buffer_with_f64_and_u8_array(
            &self.camera_buffer,
            0.0,
            &Uint8Array::from(cam.as_slice()),
        )?;

        // Acquire swap-chain texture once for the entire frame.
        let swap_tex = canvas_ctx.get_current_texture()?;
        let swap_view = swap_tex.create_view()?;

        {
            let encoder = self
                .device
                .create_command_encoder_with_descriptor(&GpuCommandEncoderDescriptor::new());

            let color_att = if self.sample_count > 1 {
                let msaa_view = self
                    .msaa_color_view
                    .as_ref()
                    .ok_or_else(|| JsValue::from_str("MSAA color view missing"))?;
                let att = GpuRenderPassColorAttachment::new(
                    GpuLoadOp::Clear,
                    GpuStoreOp::Store,
                    msaa_view,
                );
                att.set_resolve_target(&swap_view);
                att
            } else {
                GpuRenderPassColorAttachment::new(GpuLoadOp::Clear, GpuStoreOp::Store, &swap_view)
            };
            color_att.set_clear_value(&GpuColorDict::new(0.0, 0.0, 0.0, 0.0));

            let color_atts = Array::new();
            color_atts.push(&color_att);

            let geom_depth_view = if self.sample_count > 1 {
                self.msaa_depth_view
                    .as_ref()
                    .ok_or_else(|| JsValue::from_str("MSAA depth view missing"))?
            } else {
                self.depth_view
                    .as_ref()
                    .ok_or_else(|| JsValue::from_str("depth view missing"))?
            };

            let depth_att = GpuRenderPassDepthStencilAttachment::new(geom_depth_view);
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
        }

        if self.edit_mode {
            if let Some(pipelines) = self.overlay_pipelines.as_ref() {
                let handle_indices: Vec<usize> = match self.active_overlay_handle {
                    Some(sel)
                        if self
                            .overlay_handles
                            .get(sel)
                            .and_then(|o| o.as_ref())
                            .is_some() =>
                    {
                        vec![sel]
                    }
                    _ => vec![],
                };

                let camera_bg = self
                    .camera_bind_group
                    .as_ref()
                    .ok_or_else(|| JsValue::from_str("camera bind group missing"))?;

                let (overlay_color_view, overlay_depth_view) = if self.sample_count > 1 {
                    (
                        self.msaa_color_view
                            .as_ref()
                            .ok_or_else(|| JsValue::from_str("MSAA color view missing"))?,
                        self.msaa_depth_view
                            .as_ref()
                            .ok_or_else(|| JsValue::from_str("MSAA depth view missing"))?,
                    )
                } else {
                    (
                        &swap_view, // non-MSAA path
                        self.depth_view
                            .as_ref()
                            .ok_or_else(|| JsValue::from_str("depth view missing"))?,
                    )
                };

                for idx in handle_indices {
                    let handle = match self.overlay_handles.get(idx).and_then(|o| o.as_ref()) {
                        Some(h) => h,
                        None => continue,
                    };

                    let gm = match self.gpu_meshes.get(idx).and_then(|o| o.as_ref()) {
                        Some(g) => g,
                        None => continue,
                    };

                    let pos_buf = match gm.position_buffer.as_ref() {
                        Some(b) => b,
                        None => continue,
                    };

                    let vert_count = gm.vertex_count;

                    let resolve = if self.sample_count > 1 {
                        Some(&swap_view)
                    } else {
                        None
                    };

                    let _ = render_overlay(
                        handle,
                        pipelines,
                        &self.queue,
                        &self.device,
                        overlay_color_view,
                        overlay_depth_view,
                        camera_bg,
                        pos_buf,
                        vert_count,
                        resolve,
                    );
                }
            }
        }

        if self.selected_handle.is_some() {
            let _ = self.render_jfa_outline(&swap_view);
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

    fn ensure_overlay_pipelines(&mut self) -> Result<(), JsValue> {
        if self.overlay_pipelines.is_some() {
            return Ok(());
        }
        let format = self
            .swapchain_format
            .ok_or_else(|| JsValue::from_str("set_canvas_context not called"))?;

        self.overlay_pipelines = Some(OverlayPipelines::new(
            &self.device,
            &self.camera_layout,
            format,
            self.sample_count,
        )?);
        Ok(())
    }

    pub fn rebuild_overlay(&mut self, mesh_handle: u32, mesh: &mut Mesh) {
        mesh.ensure_topology_and_caches();

        let topo_version = mesh.topology_version();

        let (edge_pairs, edge_count, face_count, vertex_count) = mesh.with_topology(|t| {
            (
                t.edge_pairs().to_vec(),
                (t.edge_pairs().len() / 2) as u32,
                t.face_count() as u32,
                t.vertex_count() as u32,
            )
        });

        let indices = mesh.triangulate_loops();
        let tri_face_ids = mesh.triangle_face_id().to_vec();

        let cpu = OverlayCpuData {
            indices,
            tri_face_ids,
            edge_pairs,
            vertex_count,
            edge_count,
            face_count,
            topology_version: topo_version,
        };

        let idx = mesh_handle as usize;

        if idx >= self.overlay_handles.len() {
            self.overlay_handles.resize_with(idx + 1, || None);
        }

        let prev_pick = self
            .overlay_handles
            .get_mut(idx)
            .and_then(|o| o.as_mut())
            .and_then(|h| {
                if h.cpu.topology_version == topo_version {
                    h.pick_state.take()
                } else {
                    None
                }
            });

        let (prev_mode, prev_selected) = self
            .overlay_handles
            .get(idx)
            .and_then(|o| o.as_ref())
            .filter(|h| h.cpu.topology_version == topo_version)
            .map(|h| (h.mode, h.selected.clone()))
            .unwrap_or((OverlayMode::Face, Vec::new()));

        let mut new_handle = OverlayHandle::new(mesh_handle, cpu);
        new_handle.mode = prev_mode;
        new_handle.selected = prev_selected;
        new_handle.pick_state = prev_pick;
        self.overlay_handles[idx] = Some(new_handle);

        let _ = self.ensure_overlay_pipelines();
        if let Some(pipelines) = &self.overlay_pipelines {
            let sel_layout = &pipelines.selection_layout;
            if let Some(Some(h)) = self.overlay_handles.get_mut(idx) {
                ensure_gpu_buffers(h, &self.device, &self.queue, sel_layout);

                if !h.selected.is_empty() {
                    if let Some(sel_buf) = &h.gpu.selection_buf {
                        write_selection(&self.queue, sel_buf, h.gpu.element_count, &h.selected);
                    }
                }
            }
        }
    }

    pub fn set_overlay_mode(&mut self, mesh_handle: u32, mode: u8) {
        let idx = mesh_handle as usize;
        self.active_overlay_handle = Some(idx);

        if let Some(Some(h)) = self.overlay_handles.get_mut(idx) {
            let new_mode = OverlayMode::from_u8(mode);
            if h.mode != new_mode {
                h.mode = new_mode;
                h.selected.clear();
                if let Some(sel_buf) = &h.gpu.selection_buf {
                    write_selection(&self.queue, sel_buf, h.gpu.element_count, &[]);
                }
            }
        }
    }

    pub fn get_overlay_selection(&self, mesh_handle: u32) -> Vec<u32> {
        self.overlay_handles
            .get(mesh_handle as usize)
            .and_then(|o| o.as_ref())
            .map(|h| h.selected.clone())
            .unwrap_or_default()
    }

    pub fn get_overlay_mode(&self, mesh_handle: u32) -> u8 {
        self.overlay_handles
            .get(mesh_handle as usize)
            .and_then(|o| o.as_ref())
            .map(|h| h.mode as u8)
            .unwrap_or(2)
    }

    pub fn remove_overlay(&mut self, mesh_handle: u32) {
        let idx = mesh_handle as usize;
        if self.active_overlay_handle == Some(idx) {
            self.active_overlay_handle = None;
        }
        if let Some(slot) = self.overlay_handles.get_mut(idx) {
            *slot = None;
        }
    }

    fn ensure_pick_pipelines(&mut self) -> Result<(), JsValue> {
        if self.gpu_pick_pipelines.is_some() {
            return Ok(());
        }

        let overlay = self.overlay_pipelines.as_ref().ok_or_else(|| {
            JsValue::from_str("ensure_pick_pipelines: overlay pipelines not ready")
        })?;

        self.gpu_pick_pipelines = Some(GpuPickPipelines::new(
            &self.device,
            &self.camera_layout,       // group 0
            &overlay.selection_layout, // group 1
            &overlay.topo_layout,      // group 2
        )?);

        Ok(())
    }

    pub fn dispatch_pick_overlay(
        &mut self,
        mesh_handle: u32,
        pixel_x: u32,
        pixel_y: u32,
    ) -> Result<(), JsValue> {
        self.ensure_overlay_pipelines()?;
        self.ensure_pick_pipelines()?;

        let idx = mesh_handle as usize;

        {
            let h = self
                .overlay_handles
                .get_mut(idx)
                .and_then(|o| o.as_mut())
                .ok_or_else(|| JsValue::from_str("dispatch_pick: overlay handle not found"))?;

            if h.pick_state.is_none() {
                h.pick_state = Some(GpuPickState::new(&self.device)?);
            }

            h.pick_state.as_mut().unwrap().ensure_textures(
                &self.device,
                self.canvas_width,
                self.canvas_height,
            )?;
        }

        let mode = self.overlay_handles[idx].as_ref().unwrap().mode;

        let pos_buf = self
            .gpu_meshes
            .get(idx)
            .and_then(|o| o.as_ref())
            .and_then(|gm| gm.position_buffer.as_ref())
            .ok_or_else(|| JsValue::from_str("dispatch_pick: no GPU position buffer"))?
            .clone();

        let h = self.overlay_handles[idx].as_ref().unwrap();
        let gm_vertex_count = self
            .gpu_meshes
            .get(idx)
            .and_then(|o| o.as_ref())
            .map(|gm| gm.vertex_count)
            .unwrap_or(0);

        let draw_count = match mode {
            OverlayMode::Vertex => gm_vertex_count * 6,
            OverlayMode::Edge => h.gpu.edge_count * 6,
            OverlayMode::Face => h.gpu.face_tri_count * 3,
        };

        let overlay_pl = self.overlay_pipelines.as_ref().unwrap();
        let topo_bg: GpuBindGroup = {
            let h = self.overlay_handles[idx].as_ref().unwrap();
            let ph = h
                .gpu
                .placeholder_buf
                .as_ref()
                .ok_or_else(|| JsValue::from_str("dispatch_pick: placeholder missing"))?;

            match mode {
                OverlayMode::Vertex => {
                    make_topo_bind_group(&self.device, &overlay_pl.topo_layout, &pos_buf, ph, ph)
                }
                OverlayMode::Edge => {
                    let ep =
                        h.gpu.edge_pairs_buf.as_ref().ok_or_else(|| {
                            JsValue::from_str("dispatch_pick: edge_pairs missing")
                        })?;
                    make_topo_bind_group(&self.device, &overlay_pl.topo_layout, &pos_buf, ep, ph)
                }
                OverlayMode::Face => {
                    let fi =
                        h.gpu.face_indices_buf.as_ref().ok_or_else(|| {
                            JsValue::from_str("dispatch_pick: face_indices missing")
                        })?;
                    let fid = h
                        .gpu
                        .face_ids_buf
                        .as_ref()
                        .ok_or_else(|| JsValue::from_str("dispatch_pick: face_ids missing"))?;
                    make_topo_bind_group(&self.device, &overlay_pl.topo_layout, &pos_buf, fi, fid)
                }
            }
        };

        let camera_bg = self
            .camera_bind_group
            .as_ref()
            .ok_or_else(|| JsValue::from_str("dispatch_pick: camera bind group missing"))?
            .clone();

        let zero_sel_bg = self.overlay_handles[idx]
            .as_ref()
            .unwrap()
            .gpu
            .zero_bind_group
            .as_ref()
            .ok_or_else(|| JsValue::from_str("dispatch_pick: zero_bind_group missing"))?
            .clone();

        let pick_state = self.overlay_handles[idx]
            .as_mut()
            .unwrap()
            .pick_state
            .as_ref()
            .unwrap();

        let pick_pipelines = self.gpu_pick_pipelines.as_ref().unwrap();

        pick_state.dispatch(
            mode,
            pick_pipelines,
            &self.device,
            &self.queue,
            &camera_bg,
            &zero_sel_bg,
            &topo_bg,
            draw_count,
            pixel_x,
            pixel_y,
        )
    }

    /// Returns a JS Promise that resolves once the readback buffer is mapped.
    /// Await this before calling `finish_pick_overlay`.
    pub fn map_pick_readback(&self, mesh_handle: u32) -> Result<Promise, JsValue> {
        Ok(self
            .overlay_handles
            .get(mesh_handle as usize)
            .and_then(|o| o.as_ref())
            .and_then(|h| h.pick_state.as_ref())
            .ok_or_else(|| JsValue::from_str("map_pick_readback: no pick state"))?
            .map_readback_async())
    }

    /// Call after the Promise resolves. Reads hit ID, updates selection buffer.
    /// Returns `Some((element_id, mode))` on hit, `None` on miss.
    pub fn finish_pick_overlay(
        &mut self,
        mesh_handle: u32,
        additive: bool,
    ) -> Option<(u32, OverlayMode)> {
        let idx = mesh_handle as usize;
        let handle = self.overlay_handles.get_mut(idx)?.as_mut()?;
        let hit_id = handle.pick_state.as_ref()?.finish_map_read()?;
        let mode = handle.mode;

        if additive {
            if let Some(pos) = handle.selected.iter().position(|&x| x == hit_id) {
                handle.selected.remove(pos);
            } else {
                handle.selected.push(hit_id);
            }
        } else {
            handle.selected = vec![hit_id];
        }

        if let Some(sel_buf) = &handle.gpu.selection_buf {
            write_selection(
                &self.queue,
                sel_buf,
                handle.gpu.element_count,
                &handle.selected,
            );
        }

        Some((hit_id, mode))
    }

    pub fn apply_overlay_selection(
        &mut self,
        mesh_handle: usize,
        mode: OverlayMode,
        indices: &[u32],
    ) {
        let Some(Some(h)) = self.overlay_handles.get_mut(mesh_handle) else {
            return;
        };
        h.mode = mode;
        h.selected = indices.to_vec();
        if let Some(sel_buf) = &h.gpu.selection_buf {
            write_selection(&self.queue, sel_buf, h.gpu.element_count, indices);
        }
    }

    pub fn upload_cpu_mesh(&mut self, handle: MeshHandle, mesh: &mut Mesh) -> Result<(), JsValue> {
        let vertex_count = mesh.positions().len() as u32;
        if vertex_count == 0 {
            return Ok(());
        }

        mesh.compute_flat_normals();

        // After compute_smooth_normals, indices are guaranteed to exist
        // (ensure_topology_and_caches was called inside it for new topologies,
        //  or pre-existing valid topology was used for the fast path).
        // But for the full path, rebuild_derived() already built indices —
        // for the fast path, indices from the previous full-path build are still valid.
        // If indices are somehow empty, triangulate now.
        if mesh.indices().is_empty() && !mesh.face_counts().is_empty() {
            let new_indices = mesh.triangulate_loops();
            *mesh.indices_mut() = new_indices;
        }

        let index_count = mesh.indices().len() as u32;
        if index_count == 0 {
            return Ok(());
        }

        let idx = handle.0 as usize;

        // Determine if we need to (re)create GPU buffers.
        // Buffers must be recreated when vertex or index count changes (full path)
        // or when they don't exist yet (first evaluation).
        let existing_counts = self
            .gpu_meshes
            .get(idx)
            .and_then(|o| o.as_ref())
            .map(|gm| (gm.vertex_count, gm.index_count));

        let needs_new_buffers = existing_counts != Some((vertex_count, index_count));

        if needs_new_buffers {
            // Rust owns these buffers — they are never seen by JS (no set_mesh_buffers call).
            let vert_usage = gpu_buffer_usage::VERTEX | gpu_buffer_usage::COPY_DST;
            let idx_usage = gpu_buffer_usage::INDEX | gpu_buffer_usage::COPY_DST;
            // Also STORAGE so the geometry compute bind group stays valid if ever needed.
            let vert_usage_ext = vert_usage | gpu_buffer_usage::STORAGE;

            let pos_buf = self.device.create_buffer(&{
                let d = GpuBufferDescriptor::new((vertex_count * 12) as f64, vert_usage_ext);
                d.set_label(&format!("cpu_pos_{}", handle.0));
                d
            })?;
            let norm_buf = self.device.create_buffer(&{
                let d = GpuBufferDescriptor::new((vertex_count * 12) as f64, vert_usage_ext);
                d.set_label(&format!("cpu_norm_{}", handle.0));
                d
            })?;
            let uv_buf = self.device.create_buffer(&{
                let d = GpuBufferDescriptor::new((vertex_count * 8) as f64, vert_usage);
                d.set_label(&format!("cpu_uv_{}", handle.0));
                d
            })?;
            let idx_buf = self.device.create_buffer(&{
                let d = GpuBufferDescriptor::new((index_count * 4) as f64, idx_usage);
                d.set_label(&format!("cpu_idx_{}", handle.0));
                d
            })?;

            if idx >= self.gpu_meshes.len() {
                self.gpu_meshes.resize_with(idx + 1, || None);
            }
            let gm = self.gpu_meshes[idx].get_or_insert_with(GMesh::new);
            gm.set_vertex_buffers(
                Some(pos_buf.clone()),
                Some(norm_buf.clone()),
                Some(uv_buf.clone()),
                vertex_count,
            );
            gm.set_index_buffer(Some(idx_buf.clone()), index_count);

            // Rebuild geometry bind group so dispatch_geometry still works if needed.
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
            desc.set_label(&format!("cpu_geo_bg_{}", handle.0));
            self.gpu_meshes[idx].as_mut().unwrap().bind_group =
                Some(self.device.create_bind_group(&desc));
        }

        // Write current CPU data to GPU. Always write all channels — on the fast path
        // only positions+normals changed; on the full path everything may have changed.
        // write_buffer is cheap relative to a draw call; don't micro-optimize here.
        let gm = self.gpu_meshes[idx].as_ref().unwrap();

        // Positions: Vec3A is 16-byte aligned internally (x,y,z,_padding).
        // Extract just xyz as packed f32 triples.
        let pos_flat: Vec<f32> = mesh
            .positions()
            .iter()
            .flat_map(|p| [p.x, p.y, p.z])
            .collect();
        self.queue.write_buffer_with_f64_and_u8_array(
            gm.position_buffer.as_ref().unwrap(),
            0.0,
            &Uint8Array::from(bytemuck::cast_slice::<f32, u8>(&pos_flat)),
        )?;

        // Normals
        let norm_flat: Vec<f32> = mesh
            .normals()
            .iter()
            .flat_map(|n| [n.x, n.y, n.z])
            .collect();
        self.queue.write_buffer_with_f64_and_u8_array(
            gm.normal_buffer.as_ref().unwrap(),
            0.0,
            &Uint8Array::from(bytemuck::cast_slice::<f32, u8>(&norm_flat)),
        )?;

        // UVs — pad with zeros if not set (geometry ops may not produce UVs yet)
        let uv_flat: Vec<f32> = if mesh.uvs().len() == mesh.positions().len() {
            mesh.uvs().iter().flat_map(|uv| [uv.x, uv.y]).collect()
        } else {
            vec![0.0f32; vertex_count as usize * 2]
        };
        self.queue.write_buffer_with_f64_and_u8_array(
            gm.uv_buffer.as_ref().unwrap(),
            0.0,
            &Uint8Array::from(bytemuck::cast_slice::<f32, u8>(&uv_flat)),
        )?;

        // Indices
        self.queue.write_buffer_with_f64_and_u8_array(
            gm.index_buffer.as_ref().unwrap(),
            0.0,
            &Uint8Array::from(bytemuck::cast_slice::<u32, u8>(mesh.indices())),
        )?;

        // Update AABB for picking. Recompute from current positions.
        if !mesh.positions().is_empty() {
            let (mut mn, mut mx) = (mesh.positions()[0], mesh.positions()[0]);
            for &p in mesh.positions() {
                mn = mn.min(p);
                mx = mx.max(p);
            }
            self.set_mesh_aabb(handle, Aabb { min: mn, max: mx });
        }

        Ok(())
    }

    fn update_jfa_bind_groups(&mut self) -> Result<(), JsValue> {
        // must have views and layouts available
        let mask_view = match &self.mask_view {
            Some(v) => v,
            None => return Ok(()),
        };
        let jfa_view0 = match &self.jfa_views[0] {
            Some(v) => v,
            None => return Ok(()),
        };
        let jfa_view1 = match &self.jfa_views[1] {
            Some(v) => v,
            None => return Ok(()),
        };

        if let Some(layout) = &self.jfa_init_layout {
            let entries = Array::new();
            entries.push(&GpuBindGroupEntry::new(0, mask_view));
            entries.push(&GpuBindGroupEntry::new(1, jfa_view0));
            let desc = GpuBindGroupDescriptor::new(&entries, layout);
            desc.set_label("jfa_init_bg");
            self.jfa_init_bind_group = Some(self.device.create_bind_group(&desc));
        }

        if let Some(layout) = &self.jfa_step_layout {
            let step_buf = match &self.jfa_step_buffer {
                Some(b) => b,
                None => return Ok(()),
            };

            {
                let entries = Array::new();
                entries.push(&GpuBindGroupEntry::new(0, &GpuBufferBinding::new(step_buf)));
                entries.push(&GpuBindGroupEntry::new(1, jfa_view0)); // src
                entries.push(&GpuBindGroupEntry::new(2, jfa_view1)); // dst
                let desc = GpuBindGroupDescriptor::new(&entries, layout);
                desc.set_label("jfa_step_bg_0_to_1");
                self.jfa_step_bind_groups[0] = Some(self.device.create_bind_group(&desc));
            }

            {
                let entries = Array::new();
                entries.push(&GpuBindGroupEntry::new(0, &GpuBufferBinding::new(step_buf)));
                entries.push(&GpuBindGroupEntry::new(1, jfa_view1)); // src
                entries.push(&GpuBindGroupEntry::new(2, jfa_view0)); // dst
                let desc = GpuBindGroupDescriptor::new(&entries, layout);
                desc.set_label("jfa_step_bg_1_to_0");
                self.jfa_step_bind_groups[1] = Some(self.device.create_bind_group(&desc));
            }
        }

        // params + jfa_result + mask + sampler
        if let (Some(layout), Some(sampler), Some(params_buf)) = (
            &self.composite_layout,
            &self.composite_sampler,
            &self.outline_params_buffer,
        ) {
            let jfa_view = match &self.jfa_views[self._jfa_result_slot] {
                Some(v) => v,
                None => &jfa_view0,
            };

            let entries = Array::new();
            entries.push(&GpuBindGroupEntry::new(
                0,
                &GpuBufferBinding::new(params_buf),
            ));
            entries.push(&GpuBindGroupEntry::new(1, jfa_view));
            entries.push(&GpuBindGroupEntry::new(2, mask_view));
            entries.push(&GpuBindGroupEntry::new(3, sampler));
            let desc = GpuBindGroupDescriptor::new(&entries, layout);
            desc.set_label("composite_bg");
            self.composite_bind_group = Some(self.device.create_bind_group(&desc));
        }

        Ok(())
    }

    pub fn ensure_jfa_textures(&mut self) -> Result<(), JsValue> {
        let w = self.canvas_width;
        let h = self.canvas_height;
        if w == 0 || h == 0 {
            return Ok(());
        }

        // Reuse only if both dimensions match
        if let Some(t) = &self.mask_texture {
            let tex_w = t.width();
            let tex_h = t.height();
            if tex_w == w && tex_h == h {
                return Ok(());
            }
        }

        // Recreate all outline-related textures for the new canvas size
        self.mask_texture = None;
        self.mask_view = None;
        self.jfa_textures = [None, None];
        self.jfa_views = [None, None];
        self.jfa_init_bind_group = None;
        self.jfa_step_bind_groups = [None, None];
        self.composite_bind_group = None;

        let mask_desc = GpuTextureDescriptor::new(
            GpuTextureFormat::Rgba8unorm,
            &JsValue::from(extent2d(w, h)),
            gpu_texture_usage::RENDER_ATTACHMENT | gpu_texture_usage::TEXTURE_BINDING,
        );
        mask_desc.set_label("jfa_mask");
        let mask_tex = self.device.create_texture(&mask_desc)?;
        self.mask_view = Some(mask_tex.create_view()?);
        self.mask_texture = Some(mask_tex);

        // two rg32float textures for JFA ping-pong
        for i in 0..2usize {
            let jfa_desc = GpuTextureDescriptor::new(
                GpuTextureFormat::Rg32float,
                &JsValue::from(extent2d(w, h)),
                gpu_texture_usage::STORAGE_BINDING | gpu_texture_usage::TEXTURE_BINDING,
            );
            jfa_desc.set_label(&format!("jfa_tex_{}", i));
            let jfa_tex = self.device.create_texture(&jfa_desc)?;
            self.jfa_views[i] = Some(jfa_tex.create_view()?);
            self.jfa_textures[i] = Some(jfa_tex);
        }

        self.jfa_init_bind_group = None;
        self.jfa_step_bind_groups = [None, None];
        self.composite_bind_group = None;

        Ok(())
    }

    fn ensure_jfa_pipelines(&mut self) -> Result<(), JsValue> {
        if self.mask_pipeline.is_some() {
            return Ok(());
        }

        {
            let sm = self
                .device
                .create_shader_module(&GpuShaderModuleDescriptor::new(MASK_WGSL));
            let vs = GpuVertexState::new(&sm);
            vs.set_entry_point("vs");
            vs.set_buffers(&make_vertex_buffer_layouts());

            let targets = Array::new();
            targets.push(&GpuColorTargetState::new(GpuTextureFormat::Rgba8unorm));
            let fs = GpuFragmentState::new(&sm, &targets);
            fs.set_entry_point("fs");

            let bgls = Array::new();
            bgls.push(&self.camera_layout);
            let pl = self
                .device
                .create_pipeline_layout(&GpuPipelineLayoutDescriptor::new(&bgls));

            let desc = GpuRenderPipelineDescriptor::new(&pl, &vs);
            desc.set_fragment(&fs);
            desc.set_label("mask_pipeline");
            self.mask_pipeline = Some(self.device.create_render_pipeline(&desc)?);
        }

        {
            // jfa_init layout (mask -> rg32float)
            let entries = Array::new();
            let e0 = GpuBindGroupLayoutEntry::new(0, gpu_shader_stage::COMPUTE);
            let tl = GpuTextureBindingLayout::new();
            tl.set_sample_type(GpuTextureSampleType::Float);
            e0.set_texture(&tl);
            entries.push(&e0);

            let e1 = GpuBindGroupLayoutEntry::new(1, gpu_shader_stage::COMPUTE);
            let sl = GpuStorageTextureBindingLayout::new(GpuTextureFormat::Rg32float);
            sl.set_access(GpuStorageTextureAccess::WriteOnly);
            e1.set_storage_texture(&sl);
            entries.push(&e1);

            let desc = GpuBindGroupLayoutDescriptor::new(&entries);
            desc.set_label("jfa_init_layout");
            self.jfa_init_layout = Some(self.device.create_bind_group_layout(&desc)?);
        }

        {
            let layout = self.jfa_init_layout.as_ref().unwrap();
            let bgls = Array::new();
            bgls.push(layout);
            let pl = self
                .device
                .create_pipeline_layout(&GpuPipelineLayoutDescriptor::new(&bgls));

            let sm = self
                .device
                .create_shader_module(&GpuShaderModuleDescriptor::new(JFA_INIT_WGSL));
            let stage = GpuProgrammableStage::new(&sm);
            stage.set_entry_point("main");
            self.jfa_init_pipeline = Some(
                self.device
                    .create_compute_pipeline(&GpuComputePipelineDescriptor::new(&pl, &stage)),
            );
        }

        {
            // jfa_step layout (uniform + src texture + dst storage texture)
            let entries = Array::new();
            let e0 = GpuBindGroupLayoutEntry::new(0, gpu_shader_stage::COMPUTE);
            let bl = GpuBufferBindingLayout::new();
            bl.set_type(GpuBufferBindingType::Uniform);
            e0.set_buffer(&bl);
            entries.push(&e0);

            let e1 = GpuBindGroupLayoutEntry::new(1, gpu_shader_stage::COMPUTE);
            let tl = GpuTextureBindingLayout::new();
            tl.set_sample_type(GpuTextureSampleType::Float);
            e1.set_texture(&tl);
            entries.push(&e1);

            let e2 = GpuBindGroupLayoutEntry::new(2, gpu_shader_stage::COMPUTE);
            let sl = GpuStorageTextureBindingLayout::new(GpuTextureFormat::Rg32float);
            sl.set_access(GpuStorageTextureAccess::WriteOnly);
            e2.set_storage_texture(&sl);
            entries.push(&e2);

            let desc = GpuBindGroupLayoutDescriptor::new(&entries);
            desc.set_label("jfa_step_layout");
            self.jfa_step_layout = Some(self.device.create_bind_group_layout(&desc)?);
        }

        {
            let layout = self.jfa_step_layout.as_ref().unwrap();
            let bgls = Array::new();
            bgls.push(layout);
            let pl = self
                .device
                .create_pipeline_layout(&GpuPipelineLayoutDescriptor::new(&bgls));

            let sm = self
                .device
                .create_shader_module(&GpuShaderModuleDescriptor::new(JFA_STEP_WGSL));
            let stage = GpuProgrammableStage::new(&sm);
            stage.set_entry_point("main");
            self.jfa_step_pipeline = Some(
                self.device
                    .create_compute_pipeline(&GpuComputePipelineDescriptor::new(&pl, &stage)),
            );
        }

        {
            let buf = self.device.create_buffer(&GpuBufferDescriptor::new(
                16.0,
                gpu_buffer_usage::UNIFORM | gpu_buffer_usage::COPY_DST,
            ))?;
            self.jfa_step_buffer = Some(buf);
        }

        // Composite layout: uniform + jfa_tex + mask_tex + sampler
        {
            let entries = Array::new();

            let e0 = GpuBindGroupLayoutEntry::new(0, gpu_shader_stage::FRAGMENT);
            let bl = GpuBufferBindingLayout::new();
            bl.set_type(GpuBufferBindingType::Uniform);
            e0.set_buffer(&bl);
            entries.push(&e0);

            let e1 = GpuBindGroupLayoutEntry::new(1, gpu_shader_stage::FRAGMENT);
            let tl1 = GpuTextureBindingLayout::new();
            tl1.set_sample_type(GpuTextureSampleType::UnfilterableFloat);
            e1.set_texture(&tl1);
            entries.push(&e1);

            let e2 = GpuBindGroupLayoutEntry::new(2, gpu_shader_stage::FRAGMENT);
            let tl2 = GpuTextureBindingLayout::new();
            tl2.set_sample_type(GpuTextureSampleType::Float);
            e2.set_texture(&tl2);
            entries.push(&e2);

            let e3 = GpuBindGroupLayoutEntry::new(3, gpu_shader_stage::FRAGMENT);
            let sl = GpuSamplerBindingLayout::new();
            sl.set_type(GpuSamplerBindingType::Filtering);
            e3.set_sampler(&sl);
            entries.push(&e3);

            let desc = GpuBindGroupLayoutDescriptor::new(&entries);
            desc.set_label("composite_layout");
            self.composite_layout = Some(self.device.create_bind_group_layout(&desc)?);
        }

        {
            let format = self
                .swapchain_format
                .ok_or_else(|| JsValue::from_str("swapchain format not set"))?;
            let layout = self.composite_layout.as_ref().unwrap();
            let bgls = Array::new();
            bgls.push(layout);
            let pl = self
                .device
                .create_pipeline_layout(&GpuPipelineLayoutDescriptor::new(&bgls));

            let sm = self
                .device
                .create_shader_module(&GpuShaderModuleDescriptor::new(COMPOSITE_WGSL));
            let vs = GpuVertexState::new(&sm);
            vs.set_entry_point("vs");

            let targets = Array::new();
            // premultiplied alpha blend over existing swapchain
            let ct = GpuColorTargetState::new(format);
            let color_comp = GpuBlendComponent::new();
            color_comp.set_src_factor(GpuBlendFactor::One);
            color_comp.set_dst_factor(GpuBlendFactor::OneMinusSrcAlpha);
            color_comp.set_operation(GpuBlendOperation::Add);
            let alpha_comp = GpuBlendComponent::new();
            alpha_comp.set_src_factor(GpuBlendFactor::One);
            alpha_comp.set_dst_factor(GpuBlendFactor::OneMinusSrcAlpha);
            alpha_comp.set_operation(GpuBlendOperation::Add);
            let blend = GpuBlendState::new(&alpha_comp, &color_comp);
            ct.set_blend(&blend);
            targets.push(&ct);

            let fs = GpuFragmentState::new(&sm, &targets);
            fs.set_entry_point("fs");

            let desc = GpuRenderPipelineDescriptor::new(&pl, &vs);
            desc.set_fragment(&fs);
            desc.set_label("composite_pipeline");
            self.composite_pipeline = Some(self.device.create_render_pipeline(&desc)?);
        }

        // Sampler for composite
        {
            let sd = GpuSamplerDescriptor::new();
            sd.set_mag_filter(GpuFilterMode::Linear);
            sd.set_min_filter(GpuFilterMode::Linear);
            self.composite_sampler = Some(self.device.create_sampler_with_descriptor(&sd));
        }

        if self.outline_params_buffer.is_none() {
            let buf = self.device.create_buffer(&GpuBufferDescriptor::new(
                32.0,
                gpu_buffer_usage::UNIFORM | gpu_buffer_usage::COPY_DST,
            ))?;
            self.outline_params_buffer = Some(buf);
        }

        let _ = self.update_jfa_bind_groups();

        Ok(())
    }

    fn render_jfa_outline(&mut self, swap_view: &GpuTextureView) -> Result<(), JsValue> {
        let selected_idx = match self.selected_handle {
            Some(i) => i,
            None => return Ok(()),
        };

        self.ensure_jfa_textures()?;
        self.ensure_jfa_pipelines()?;
        self.update_jfa_bind_groups()?;

        let w = self.canvas_width;
        let h = self.canvas_height;
        if w == 0 || h == 0 {
            return Ok(());
        }

        let mask_view = self
            .mask_view
            .as_ref()
            .ok_or_else(|| JsValue::from_str("mask view missing"))?;
        let camera_bg = self
            .camera_bind_group
            .as_ref()
            .ok_or_else(|| JsValue::from_str("camera bg missing"))?;
        let mask_pipeline = self
            .mask_pipeline
            .as_ref()
            .ok_or_else(|| JsValue::from_str("mask pipeline missing"))?;

        let encoder = self
            .device
            .create_command_encoder_with_descriptor(&GpuCommandEncoderDescriptor::new());

        // Pass 1: render selected mesh into mask texture
        {
            let color_att =
                GpuRenderPassColorAttachment::new(GpuLoadOp::Clear, GpuStoreOp::Store, mask_view);
            color_att.set_clear_value(&GpuColorDict::new(0.0, 0.0, 0.0, 0.0));
            let color_atts = Array::new();
            color_atts.push(&color_att);

            let pass_desc = GpuRenderPassDescriptor::new(&color_atts);
            let pass = encoder.begin_render_pass(&pass_desc)?;
            pass.set_pipeline(mask_pipeline);
            pass.set_bind_group(0, Some(camera_bg));

            if let Some(Some(gm)) = self.gpu_meshes.get(selected_idx) {
                if let (Some(pos), Some(norm), Some(uv)) =
                    (&gm.position_buffer, &gm.normal_buffer, &gm.uv_buffer)
                {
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
            }
            pass.end();
        }

        // Pass 2: JFA init
        {
            let init_pipeline = self
                .jfa_init_pipeline
                .as_ref()
                .ok_or_else(|| JsValue::from_str("jfa init pipeline missing"))?;
            let init_bg = self
                .jfa_init_bind_group
                .as_ref()
                .ok_or_else(|| JsValue::from_str("jfa init bind group missing"))?;

            let pass = encoder.begin_compute_pass_with_descriptor(&GpuComputePassDescriptor::new());
            pass.set_pipeline(init_pipeline);
            pass.set_bind_group(0, Some(init_bg));
            pass.dispatch_workgroups_with_workgroup_count_y_and_workgroup_count_z(
                (w + 7) / 8,
                (h + 7) / 8,
                1,
            );
            pass.end();
        }

        // Pass 3: JFA steps
        {
            let step_pipeline = self
                .jfa_step_pipeline
                .as_ref()
                .ok_or_else(|| JsValue::from_str("jfa step pipeline missing"))?
                .clone();
            let step_buf = self
                .jfa_step_buffer
                .as_ref()
                .ok_or_else(|| JsValue::from_str("jfa step buffer missing"))?
                .clone();

            let max_dim = w.max(h);
            let mut step = {
                let mut s = 1u32;
                while s < max_dim {
                    s <<= 1;
                }
                s >> 1
            };

            let mut src = 0usize;
            while step >= 1 {
                let step_data = [step, 0u32, 0u32, 0u32];
                let step_bytes = bytemuck::bytes_of(&step_data);
                self.queue.write_buffer_with_f64_and_u8_array(
                    &step_buf,
                    0.0,
                    &Uint8Array::from(step_bytes),
                )?;

                let bg_idx = if src == 0 { 0 } else { 1 };
                let bg = self.jfa_step_bind_groups[bg_idx]
                    .as_ref()
                    .ok_or_else(|| JsValue::from_str("jfa step bind group missing"))?;

                let pass =
                    encoder.begin_compute_pass_with_descriptor(&GpuComputePassDescriptor::new());
                pass.set_pipeline(&step_pipeline);
                pass.set_bind_group(0, Some(bg));
                pass.dispatch_workgroups_with_workgroup_count_y_and_workgroup_count_z(
                    (w + 7) / 8,
                    (h + 7) / 8,
                    1,
                );
                pass.end();

                src = 1 - src;
                step >>= 1;
            }

            self._jfa_result_slot = src;
        }

        // Update composite bind-group to point at the correct JFA result slot.
        self.update_jfa_bind_groups()?;

        {
            let composite_pipeline = self
                .composite_pipeline
                .as_ref()
                .ok_or_else(|| JsValue::from_str("composite pipeline missing"))?;
            let bg = self
                .composite_bind_group
                .as_ref()
                .ok_or_else(|| JsValue::from_str("composite bind group missing"))?;

            let [r, g, b, a] = self.outline_color;
            let farr = [self.outline_px, w as f32, h as f32, 0.0f32, r, g, b, a];
            let params_buf = self
                .outline_params_buffer
                .as_ref()
                .ok_or_else(|| JsValue::from_str("outline params buf missing"))?;
            self.queue.write_buffer_with_f64_and_u8_array(
                params_buf,
                0.0,
                &Uint8Array::from(bytemuck::cast_slice::<f32, u8>(&farr)),
            )?;

            let color_att =
                GpuRenderPassColorAttachment::new(GpuLoadOp::Load, GpuStoreOp::Store, swap_view);
            let color_atts = Array::new();
            color_atts.push(&color_att);
            let pass_desc = GpuRenderPassDescriptor::new(&color_atts);

            let pass = encoder.begin_render_pass(&pass_desc)?;
            pass.set_pipeline(composite_pipeline);
            pass.set_bind_group(0, Some(bg));
            pass.draw(3);
            pass.end();
        }

        let cmds = Array::new();
        cmds.push(&encoder.finish());
        self.queue.submit(&cmds);

        Ok(())
    }

    pub fn set_outline_params(
        &mut self,
        outline_px: f32,
        r: f32,
        g: f32,
        b: f32,
        a: f32,
    ) -> Result<(), JsValue> {
        self.outline_px = outline_px;
        self.outline_color = [r, g, b, a];
        Ok(())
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
