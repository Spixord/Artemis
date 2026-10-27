use crate::core::nodes::render::gmesh::GMesh;
use crate::core::nodes::render::states::utils::extent2d;
use crate::core::picking::error::PickError;
use crate::core::resources::scene_object::MeshBatchRecord;
use js_sys::Promise;
use wasm_bindgen::sys::Undefined;
use web_sys::{
    GpuBindGroup, GpuBindGroupLayout, GpuBuffer, GpuBufferDescriptor, GpuColorTargetState,
    GpuCommandEncoderDescriptor, GpuCompareFunction, GpuDepthStencilState, GpuDevice,
    GpuFragmentState, GpuIndexFormat, GpuLoadOp, GpuMultisampleState, GpuPipelineLayoutDescriptor,
    GpuPrimitiveState, GpuPrimitiveTopology, GpuQueue, GpuRenderPassColorAttachment,
    GpuRenderPassDepthStencilAttachment, GpuRenderPassDescriptor, GpuRenderPipeline,
    GpuRenderPipelineDescriptor, GpuShaderModuleDescriptor, GpuStoreOp, GpuTexture,
    GpuTextureDescriptor, GpuTextureFormat, GpuTextureView, GpuVertexAttribute,
    GpuVertexBufferLayout, GpuVertexFormat, GpuVertexState, GpuVertexStepMode, gpu_buffer_usage,
    gpu_texture_usage,
};

pub(crate) struct ObjectPickPipelines {
    pipeline: GpuRenderPipeline,
}

pub(crate) struct ObjectPickState {
    pick_texture: Option<GpuTexture>,
    pick_view: Option<GpuTextureView>,
    depth_texture: Option<GpuTexture>,
    depth_view: Option<GpuTextureView>,
    readback_buf: GpuBuffer,
    tex_width: u32,
    tex_height: u32,
}

impl ObjectPickPipelines {
    pub fn new(
        device: &GpuDevice,
        camera_layout: &GpuBindGroupLayout,
        object_layout: &GpuBindGroupLayout,
        transform_layout: &GpuBindGroupLayout,
    ) -> Result<Self, PickError> {
        let sm = device.create_shader_module(&GpuShaderModuleDescriptor::new(include_str!(
            "pick_shader.wgsl"
        )));

        let layouts: [js_sys::JsOption<GpuBindGroupLayout>; 3] = [
            js_sys::JsOption::wrap((*camera_layout).clone()),
            js_sys::JsOption::wrap((*object_layout).clone()),
            js_sys::JsOption::wrap((*transform_layout).clone()),
        ];
        let pl = device.create_pipeline_layout(&GpuPipelineLayoutDescriptor::new(&layouts));

        let attrs = GpuVertexAttribute::new(GpuVertexFormat::Float32x3, 0, 0);

        let vbl = GpuVertexBufferLayout::new(12, &[attrs]);
        vbl.set_step_mode(GpuVertexStepMode::Vertex);

        let vertex_layouts: [js_sys::JsOption<GpuVertexBufferLayout>; 1] =
            [js_sys::JsOption::wrap(vbl.clone())];

        let vs = GpuVertexState::new(&sm);
        vs.set_entry_point("vs");
        vs.set_buffers(&vertex_layouts);

        let targets: [js_sys::JsOption<GpuColorTargetState>; 1] = [js_sys::JsOption::wrap(
            GpuColorTargetState::new(GpuTextureFormat::R32uint),
        )];
        let fs = GpuFragmentState::new(&sm, &targets);
        fs.set_entry_point("fs");

        let prim = GpuPrimitiveState::new();
        prim.set_topology(GpuPrimitiveTopology::TriangleList);

        let ms = GpuMultisampleState::new();
        ms.set_count(1);

        let depth = GpuDepthStencilState::new(GpuTextureFormat::Depth24plus);
        depth.set_depth_write_enabled(true);
        depth.set_depth_compare(GpuCompareFunction::Less);

        let desc = GpuRenderPipelineDescriptor::new(&pl, &vs);
        desc.set_fragment(&fs);
        desc.set_primitive(&prim);
        desc.set_multisample(&ms);
        desc.set_depth_stencil(&depth);
        desc.set_label("object_pick_pipeline");

        let pipeline = device.create_render_pipeline(&desc)?;

        Ok(Self { pipeline })
    }
}

impl ObjectPickState {
    pub fn new(device: &GpuDevice) -> Result<Self, PickError> {
        let readback_buf = device.create_buffer(&{
            let d = GpuBufferDescriptor::new(
                4,
                gpu_buffer_usage::MAP_READ | gpu_buffer_usage::COPY_DST,
            );
            d.set_label("object_pick_readback");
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
        td.set_label("object_pick_texture");
        let tex = device.create_texture(&td)?;
        self.pick_view = Some(tex.create_view()?);
        self.pick_texture = Some(tex);

        let dd = GpuTextureDescriptor::new(
            GpuTextureFormat::Depth24plus,
            &[js_sys::Number::from(width), js_sys::Number::from(height)],
            gpu_texture_usage::RENDER_ATTACHMENT,
        );
        dd.set_label("object_pick_depth");
        let depth = device.create_texture(&dd)?;
        self.depth_view = Some(depth.create_view()?);
        self.depth_texture = Some(depth);

        self.tex_width = width;
        self.tex_height = height;
        Ok(())
    }

    pub fn dispatch(
        &mut self,
        pipelines: &ObjectPickPipelines,
        device: &GpuDevice,
        queue: &GpuQueue,
        camera_bg: &GpuBindGroup,
        objects_bg: &GpuBindGroup,
        transform_bg: &GpuBindGroup,
        gpu_meshes: &[Option<GMesh>],
        batches: &[MeshBatchRecord],
        pixel_x: u32,
        pixel_y: u32,
        width: u32,
        height: u32,
    ) -> Result<(), PickError> {
        self.ensure_textures(device, width, height)?;

        let pick_view = self
            .pick_view
            .as_ref()
            .ok_or(PickError::NotFound("object pick view".into()))?;
        let depth_view = self
            .depth_view
            .as_ref()
            .ok_or(PickError::NotFound("object pick depth view".into()))?;
        let pick_tex = self
            .pick_texture
            .as_ref()
            .ok_or(PickError::NotFound("object pick texture".into()))?;

        let encoder =
            device.create_command_encoder_with_descriptor(&GpuCommandEncoderDescriptor::new());

        let color_att = GpuRenderPassColorAttachment::new_with_gpu_texture_view(
            GpuLoadOp::Clear,
            GpuStoreOp::Store,
            pick_view,
        );
        let clear = [
            js_sys::Number::from(0u32),
            js_sys::Number::from(0),
            js_sys::Number::from(0),
            js_sys::Number::from(0),
        ];
        color_att.set_clear_value(&clear);

        let color_attrs: [js_sys::JsOption<GpuRenderPassColorAttachment>; 1] =
            [js_sys::JsOption::wrap(color_att)];

        let depth_att = GpuRenderPassDepthStencilAttachment::new_with_gpu_texture_view(depth_view);
        depth_att.set_depth_load_op(GpuLoadOp::Clear);
        depth_att.set_depth_store_op(GpuStoreOp::Discard);
        depth_att.set_depth_clear_value(1.0);

        let pass_desc = GpuRenderPassDescriptor::new(&color_attrs);
        pass_desc.set_depth_stencil_attachment(&depth_att);

        let pass = encoder.begin_render_pass(&pass_desc)?;
        pass.set_pipeline(&pipelines.pipeline);
        pass.set_bind_group(0, Some(camera_bg));
        pass.set_bind_group(1, Some(objects_bg));
        pass.set_bind_group(2, Some(transform_bg));

        for batch in batches {
            let Some(gm) = gpu_meshes
                .get(batch.mesh_id as usize)
                .and_then(|o| o.as_ref())
            else {
                continue;
            };

            let (Some(pos), Some(idx_buf)) = (&gm.position_buffer, &gm.index_buffer) else {
                continue;
            };

            pass.set_vertex_buffer(0, Some(pos));

            pass.set_index_buffer_with_f64_and_f64(
                idx_buf,
                GpuIndexFormat::Uint32,
                0.0,
                (batch.index_count * 4) as f64,
            );

            pass.draw_indexed_with_instance_count_and_first_index_and_base_vertex_and_first_instance(
                batch.index_count,
                batch.instance_count,
                batch.first_index,
                batch.base_vertex,
                batch.first_instance,
            );
        }

        pass.end();

        let src = web_sys::GpuTexelCopyTextureInfo::new(pick_tex);
        src.set_mip_level(0);

        let origin = [
            js_sys::Number::from(pixel_x),
            js_sys::Number::from(pixel_y),
            js_sys::Number::from(0u32),
        ];
        src.set_origin(&origin);

        let dst = web_sys::GpuTexelCopyBufferInfo::new(&self.readback_buf);
        dst.set_offset(0);
        dst.set_bytes_per_row(256);

        encoder.copy_texture_to_buffer_with_gpu_extent_3d_dict(&src, &dst, &extent2d(1, 1))?;

        let command_buffer = encoder.finish();
        queue.submit(&[command_buffer]);

        Ok(())
    }

    pub fn map_readback_async(&self) -> Promise<Undefined> {
        self.readback_buf
            .map_async_with_u32(web_sys::gpu_map_mode::READ, 0)
    }

    pub fn finish_map_read(&self) -> Option<u32> {
        let mapped = self.readback_buf.get_mapped_range().ok()?;
        let view = js_sys::Uint32Array::new(&mapped);
        let hit = view.get_index(0);
        self.readback_buf.unmap();

        if hit == 0 { None } else { Some(hit) }
    }

    pub fn pick_texture(&self) -> Option<&GpuTexture> {
        self.pick_texture.as_ref()
    }
}
