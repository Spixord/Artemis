use crate::core::picking::error::PickError;
use crate::core::picking::mesh_elements::state::OverlayMode;
use js_sys::Promise;
use wasm_bindgen::sys::Undefined;
use web_sys::{
    GpuBindGroup, GpuBindGroupLayout, GpuBuffer, GpuBufferDescriptor, GpuColorTargetState,
    GpuCommandEncoderDescriptor, GpuCompareFunction, GpuDepthStencilState, GpuDevice,
    GpuExtent3dDict, GpuFragmentState, GpuLoadOp, GpuMultisampleState, GpuPipelineLayoutDescriptor,
    GpuPrimitiveState, GpuPrimitiveTopology, GpuQueue, GpuRenderPassColorAttachment,
    GpuRenderPassDepthStencilAttachment, GpuRenderPassDescriptor, GpuRenderPipeline,
    GpuRenderPipelineDescriptor, GpuShaderModuleDescriptor, GpuStoreOp, GpuTexelCopyBufferInfo,
    GpuTexelCopyTextureInfo, GpuTexture, GpuTextureDescriptor, GpuTextureFormat, GpuTextureView,
    GpuVertexState, gpu_buffer_usage, gpu_texture_usage,
};

pub struct GpuPickPipelines {
    pub vertex: GpuRenderPipeline,
    pub edge: GpuRenderPipeline,
    pub face: GpuRenderPipeline,
}

impl GpuPickPipelines {
    pub fn new(
        device: &GpuDevice,
        camera_layout: &GpuBindGroupLayout,
        transform_layout: &GpuBindGroupLayout,
        selection_layout: &GpuBindGroupLayout,
        topo_layout: &GpuBindGroupLayout,
    ) -> Result<Self, PickError> {
        let vertex = build_pick_pipeline(
            device,
            &[
                camera_layout,
                transform_layout,
                selection_layout,
                topo_layout,
            ],
            include_str!("shaders/pick/vertex_pick.wgsl"),
            GpuPrimitiveTopology::TriangleList,
            "pick_vertex",
        )?;

        let edge = build_pick_pipeline(
            device,
            &[
                camera_layout,
                transform_layout,
                selection_layout,
                topo_layout,
            ],
            include_str!("shaders/pick/edge_pick.wgsl"),
            GpuPrimitiveTopology::TriangleList,
            "pick_edge",
        )?;

        let face = build_pick_pipeline(
            device,
            &[
                camera_layout,
                transform_layout,
                selection_layout,
                topo_layout,
            ],
            include_str!("shaders/pick/face_pick.wgsl"),
            GpuPrimitiveTopology::TriangleList,
            "pick_face",
        )?;

        Ok(Self { vertex, edge, face })
    }
}

fn build_pick_pipeline(
    device: &GpuDevice,
    bind_group_layouts: &[&GpuBindGroupLayout],
    wgsl: &str,
    topology: GpuPrimitiveTopology,
    label: &str,
) -> Result<GpuRenderPipeline, PickError> {
    let sm_desc = GpuShaderModuleDescriptor::new(wgsl);
    sm_desc.set_label(label);
    let module = device.create_shader_module(&sm_desc);

    let vs = GpuVertexState::new(&module);
    vs.set_entry_point("vs");

    let targets: [js_sys::JsOption<GpuColorTargetState>; 1] =
        [js_sys::JsOption::<GpuColorTargetState>::wrap(
            GpuColorTargetState::new(GpuTextureFormat::R32uint),
        )];

    let fs = GpuFragmentState::new(&module, &targets);
    fs.set_entry_point("fs");

    let depth = GpuDepthStencilState::new(GpuTextureFormat::Depth24plus);
    depth.set_depth_write_enabled(true);
    depth.set_depth_compare(GpuCompareFunction::LessEqual);

    let mut bgls: Vec<js_sys::JsOption<GpuBindGroupLayout>> = Vec::new();

    for l in bind_group_layouts {
        bgls.push(js_sys::JsOption::wrap((**l).clone()));
    }

    let pl_desc = GpuPipelineLayoutDescriptor::new(&bgls);
    let pl = device.create_pipeline_layout(&pl_desc);

    let prim = GpuPrimitiveState::new();
    prim.set_topology(topology);

    let ms = GpuMultisampleState::new();
    ms.set_count(1);

    let desc = GpuRenderPipelineDescriptor::new(&pl, &vs);
    desc.set_fragment(&fs);
    desc.set_primitive(&prim);
    desc.set_depth_stencil(&depth);
    desc.set_multisample(&ms);
    desc.set_label(&format!("{}_pipeline", label));

    let render_pipeline = device.create_render_pipeline(&desc)?;

    Ok(render_pipeline)
}

pub struct GpuPickState {
    pick_texture: Option<GpuTexture>,
    pick_view: Option<GpuTextureView>,

    depth_texture: Option<GpuTexture>,
    depth_view: Option<GpuTextureView>,

    readback_buf: GpuBuffer,

    tex_width: u32,
    tex_height: u32,
}

impl GpuPickState {
    pub fn new(device: &GpuDevice) -> Result<Self, PickError> {
        let readback_buf = device.create_buffer(&{
            let d = GpuBufferDescriptor::new(
                4,
                gpu_buffer_usage::MAP_READ | gpu_buffer_usage::COPY_DST,
            );
            d.set_label("pick_readback");
            d
        })?;

        Ok(Self {
            pick_texture: None,
            pick_view: None,
            depth_texture: None,
            depth_view: None,
            readback_buf,
            tex_width: 0,
            tex_height: 0,
        })
    }

    /// (Re)create pick texture + depth if canvas dimensions changed.
    pub fn ensure_textures(
        &mut self,
        device: &GpuDevice,
        width: u32,
        height: u32,
    ) -> Result<(), PickError> {
        if self.tex_width == width && self.tex_height == height {
            return Ok(());
        }

        let td = GpuTextureDescriptor::new(
            GpuTextureFormat::R32uint,
            &[js_sys::Number::from(width), js_sys::Number::from(height)],
            gpu_texture_usage::RENDER_ATTACHMENT | gpu_texture_usage::COPY_SRC,
        );
        td.set_label("pick_texture");
        let tex = device.create_texture(&td)?;
        self.pick_view = Some(tex.create_view()?);
        self.pick_texture = Some(tex);

        let dd = GpuTextureDescriptor::new(
            GpuTextureFormat::Depth24plus,
            &[js_sys::Number::from(width), js_sys::Number::from(height)],
            gpu_texture_usage::RENDER_ATTACHMENT,
        );
        dd.set_label("pick_depth");
        let depth = device.create_texture(&dd)?;
        self.depth_view = Some(depth.create_view()?);
        self.depth_texture = Some(depth);

        self.tex_width = width;
        self.tex_height = height;

        Ok(())
    }

    #[allow(clippy::too_many_arguments)]
    pub fn dispatch(
        &self,
        mode: OverlayMode,
        pipelines: &GpuPickPipelines,
        device: &GpuDevice,
        queue: &GpuQueue,
        camera_bg: &GpuBindGroup,
        transform_bg: &GpuBindGroup,
        zero_sel_bg: &GpuBindGroup,
        topo_bg: &GpuBindGroup,
        draw_count: u32,
        object_index: u32,
        pixel_x: u32,
        pixel_y: u32,
    ) -> Result<(), PickError> {
        let pick_view = self
            .pick_view
            .as_ref()
            .ok_or(PickError::NotFound("pick view".into()))?;
        let depth_view = self
            .depth_view
            .as_ref()
            .ok_or(PickError::NotFound("pick depth view".into()))?;
        let pick_tex = self
            .pick_texture
            .as_ref()
            .ok_or(PickError::NotFound("pick texture".into()))?;

        let pipeline = match mode {
            OverlayMode::Vertex => &pipelines.vertex,
            OverlayMode::Edge => &pipelines.edge,
            OverlayMode::Face => &pipelines.face,
        };

        let encoder =
            device.create_command_encoder_with_descriptor(&GpuCommandEncoderDescriptor::new());

        let color_att = GpuRenderPassColorAttachment::new_with_gpu_texture_view(
            GpuLoadOp::Clear,
            GpuStoreOp::Store,
            pick_view,
        );

        let clear: [js_sys::Number; 4] = [
            js_sys::Number::from(0u32),
            js_sys::Number::from(0u32),
            js_sys::Number::from(0u32),
            js_sys::Number::from(0u32),
        ];

        color_att.set_clear_value(&clear);

        let color_attrs: [js_sys::JsOption<GpuRenderPassColorAttachment>; 1] =
            [js_sys::JsOption::<GpuRenderPassColorAttachment>::wrap(
                color_att,
            )];

        let depth_att = GpuRenderPassDepthStencilAttachment::new_with_gpu_texture_view(depth_view);
        depth_att.set_depth_load_op(GpuLoadOp::Clear);
        depth_att.set_depth_store_op(GpuStoreOp::Discard);
        depth_att.set_depth_clear_value(1.0);

        let pass_desc = GpuRenderPassDescriptor::new(&color_attrs);
        pass_desc.set_depth_stencil_attachment(&depth_att);

        let pass = encoder.begin_render_pass(&pass_desc)?;

        pass.set_pipeline(pipeline);
        pass.set_bind_group(0, Some(camera_bg));
        pass.set_bind_group(1, Some(transform_bg));
        pass.set_bind_group(2, Some(zero_sel_bg));
        pass.set_bind_group(3, Some(topo_bg));

        pass.draw_with_instance_count_and_first_vertex_and_first_instance(
            draw_count,
            1,
            0,
            object_index,
        );
        pass.end();

        let src = GpuTexelCopyTextureInfo::new(pick_tex);
        src.set_mip_level(0);

        let origin: [js_sys::Number; 3] = [
            js_sys::Number::from(pixel_x),
            js_sys::Number::from(pixel_y),
            js_sys::Number::from(0u32),
        ];

        src.set_origin(&origin);

        let dst = GpuTexelCopyBufferInfo::new(&self.readback_buf);
        dst.set_offset(0);
        dst.set_bytes_per_row(256); // required

        let copy_size = extent2d(1, 1);

        encoder.copy_texture_to_buffer_with_gpu_extent_3d_dict(&src, &dst, &copy_size)?;

        let command_buffers = encoder.finish();
        queue.submit(&[command_buffers]);

        Ok(())
    }

    /// Returns a JS Promise that resolves once the readback buffer is mapped.
    pub fn map_readback_async(&self) -> Promise<Undefined> {
        self.readback_buf
            .map_async_with_u32(web_sys::gpu_map_mode::READ, 0)
    }

    /// Call after the Promise resolves.  Returns `Some(id)` on hit, `None` on miss.
    pub fn finish_map_read(&self) -> Option<u32> {
        let mapped = self.readback_buf.get_mapped_range().ok()?;
        let view = js_sys::Uint32Array::new(&mapped);
        let hit = view.get_index(0);
        self.readback_buf.unmap();

        if hit == 0 { None } else { Some(hit - 1) }
    }

    pub fn dispatch_box(
        &mut self,
        mode: OverlayMode,
        pipelines: &GpuPickPipelines,
        device: &GpuDevice,
        queue: &GpuQueue,
        camera_bg: &GpuBindGroup,
        transform_bg: &GpuBindGroup,
        zero_sel_bg: &GpuBindGroup,
        topo_bg: &GpuBindGroup,
        draw_count: u32,
        object_index: u32,
        x0: u32,
        y0: u32,
        x1: u32,
        y1: u32,
    ) -> Result<(GpuBuffer, u32, u32), PickError> {
        let tex_w = self.tex_width;
        let tex_h = self.tex_height;

        if tex_w == 0 || tex_h == 0 {
            return Err(PickError::NotFound("box pick textures".into()));
        }

        let x0 = x0.min(tex_w.saturating_sub(1));
        let y0 = y0.min(tex_h.saturating_sub(1));
        let x1 = x1.min(tex_w);
        let y1 = y1.min(tex_h);

        let rect_w = x1.saturating_sub(x0).max(1);
        let rect_h = y1.saturating_sub(y0).max(1);

        // Align bytes_per_row to 256 (WebGPU requirement)
        let bytes_per_row = ((rect_w * 4 + 255) / 256) * 256;
        let total_bytes = bytes_per_row * rect_h;

        let readback = device.create_buffer(&{
            let d = GpuBufferDescriptor::new(
                total_bytes,
                gpu_buffer_usage::MAP_READ | gpu_buffer_usage::COPY_DST,
            );
            d.set_label("box_pick_readback");
            d
        })?;

        // Render full scene into pick texture (same as single-pixel dispatch)
        let pick_view = self
            .pick_view
            .as_ref()
            .ok_or(PickError::NotFound("box pick view".into()))?;
        let depth_view = self
            .depth_view
            .as_ref()
            .ok_or(PickError::NotFound("box pick depth view".into()))?;
        let pick_tex = self
            .pick_texture
            .as_ref()
            .ok_or(PickError::NotFound("box pick texture".into()))?;

        let pipeline = match mode {
            OverlayMode::Vertex => &pipelines.vertex,
            OverlayMode::Edge => &pipelines.edge,
            OverlayMode::Face => &pipelines.face,
        };

        let encoder =
            device.create_command_encoder_with_descriptor(&GpuCommandEncoderDescriptor::new());

        // Render pass — identical to single-pixel dispatch
        {
            let clear = [
                js_sys::Number::from(0),
                js_sys::Number::from(0),
                js_sys::Number::from(0),
                js_sys::Number::from(0),
            ];

            let color_att = GpuRenderPassColorAttachment::new_with_gpu_texture_view(
                GpuLoadOp::Clear,
                GpuStoreOp::Store,
                pick_view,
            );
            color_att.set_clear_value(&clear);

            let color_attrs: [js_sys::JsOption<GpuRenderPassColorAttachment>; 1] =
                [js_sys::JsOption::<GpuRenderPassColorAttachment>::wrap(
                    color_att,
                )];

            let depth_att =
                GpuRenderPassDepthStencilAttachment::new_with_gpu_texture_view(depth_view);
            depth_att.set_depth_load_op(GpuLoadOp::Clear);
            depth_att.set_depth_store_op(GpuStoreOp::Discard);
            depth_att.set_depth_clear_value(1.0);
            let pass_desc = GpuRenderPassDescriptor::new(&color_attrs);
            pass_desc.set_depth_stencil_attachment(&depth_att);

            let pass = encoder.begin_render_pass(&pass_desc)?;
            pass.set_pipeline(pipeline);

            pass.set_bind_group(0, Some(camera_bg));
            pass.set_bind_group(1, Some(transform_bg));
            pass.set_bind_group(2, Some(zero_sel_bg));
            pass.set_bind_group(3, Some(topo_bg));

            pass.draw_with_instance_count_and_first_vertex_and_first_instance(
                draw_count,
                1,
                0,
                object_index,
            );

            pass.end();
        }

        // Copy rect instead of single pixel

        let src = GpuTexelCopyTextureInfo::new(pick_tex);
        src.set_mip_level(0);

        let origin = [
            js_sys::Number::from(x0),
            js_sys::Number::from(y0),
            js_sys::Number::from(0u32),
        ];

        src.set_origin(&origin);

        let dst = GpuTexelCopyBufferInfo::new(&readback);
        dst.set_offset(0);
        dst.set_bytes_per_row(bytes_per_row);

        encoder.copy_texture_to_buffer_with_gpu_extent_3d_dict(
            &src,
            &dst,
            &extent2d(rect_w, rect_h),
        )?;

        let command_buffer = encoder.finish();
        queue.submit(&[command_buffer]);

        Ok((readback, rect_w, rect_h))
    }

    /// Read all unique non-zero IDs from a mapped box-readback buffer.
    /// `bytes_per_row` is always aligned to 256; `rect_w` is the actual pixel width.
    pub fn collect_box_hits(buf: &GpuBuffer, rect_w: u32, rect_h: u32) -> Vec<u32> {
        use std::collections::HashSet;
        let bytes_per_row_aligned = ((rect_w * 4 + 255) / 256) * 256;
        let mapped = match buf.get_mapped_range() {
            Ok(r) => r,
            Err(_) => return Vec::new(),
        };
        let view = js_sys::Uint32Array::new(&mapped);
        let u32s_per_row = bytes_per_row_aligned / 4;
        let mut seen: HashSet<u32> = HashSet::new();
        for row in 0..rect_h {
            for col in 0..rect_w {
                let id = view.get_index(row * u32s_per_row + col);
                if id != 0 {
                    seen.insert(id - 1); // stored as id+1 to distinguish miss
                }
            }
        }
        buf.unmap();
        seen.into_iter().collect()
    }

    pub fn pick_texture(&self) -> Option<&GpuTexture> {
        self.pick_texture.as_ref()
    }
}

fn extent2d(width: u32, height: u32) -> GpuExtent3dDict {
    let e = GpuExtent3dDict::new(width);
    e.set_height(height);
    e.set_depth_or_array_layers(1);
    e
}
