use crate::core::nodes::gpu::context::utils::extent2d;
use crate::core::nodes::gpu::gmesh::GMesh;
use artemis_plugin_api::{MeshHandle, ObjectHandle};
use js_sys::{Array, Promise, Uint8Array};
use wasm_bindgen::JsValue;
use web_sys::{
    GpuBindGroup, GpuBindGroupDescriptor, GpuBindGroupEntry, GpuBindGroupLayout,
    GpuBindGroupLayoutDescriptor, GpuBindGroupLayoutEntry, GpuBuffer, GpuBufferBinding,
    GpuBufferBindingLayout, GpuBufferBindingType, GpuBufferDescriptor, GpuColorTargetState,
    GpuCommandEncoderDescriptor, GpuCompareFunction, GpuDepthStencilState, GpuDevice,
    GpuFragmentState, GpuLoadOp, GpuMultisampleState, GpuPipelineLayoutDescriptor,
    GpuPrimitiveState, GpuPrimitiveTopology, GpuQueue, GpuRenderPassColorAttachment,
    GpuRenderPassDepthStencilAttachment, GpuRenderPassDescriptor, GpuRenderPipeline,
    GpuRenderPipelineDescriptor, GpuShaderModuleDescriptor, GpuStoreOp, GpuTexture,
    GpuTextureDescriptor, GpuTextureFormat, GpuTextureView, GpuVertexState, gpu_buffer_usage,
    gpu_shader_stage, gpu_texture_usage,
};

pub(crate) struct ObjectPickPipelines {
    pipeline: GpuRenderPipeline,
    object_layout: GpuBindGroupLayout,
}

pub(crate) struct ObjectPickState {
    pick_texture: Option<GpuTexture>,
    pick_view: Option<GpuTextureView>,
    depth_texture: Option<GpuTexture>,
    depth_view: Option<GpuTextureView>,
    readback_buf: GpuBuffer,
    object_id_buf: GpuBuffer,
    object_id_bg: GpuBindGroup,
    tex_width: u32,
    tex_height: u32,
}

impl ObjectPickPipelines {
    pub fn new(
        device: &GpuDevice,
        camera_layout: &GpuBindGroupLayout,
        model_matrix_layout: &GpuBindGroupLayout,
        geometry_layout_ro: &GpuBindGroupLayout,
    ) -> Result<Self, JsValue> {
        let sm = device.create_shader_module(&GpuShaderModuleDescriptor::new(include_str!(
            "pick_shader.wgsl"
        )));

        let object_entries = Array::new();
        let e0 =
            GpuBindGroupLayoutEntry::new(0, gpu_shader_stage::VERTEX | gpu_shader_stage::FRAGMENT);
        let bl0 = GpuBufferBindingLayout::new();
        bl0.set_type(GpuBufferBindingType::Uniform);
        e0.set_buffer(&bl0);
        object_entries.push(&e0);

        let object_layout_desc = GpuBindGroupLayoutDescriptor::new(&object_entries);
        object_layout_desc.set_label("object_pick_layout");
        let object_layout = device.create_bind_group_layout(&object_layout_desc)?;

        let layouts = Array::new();
        layouts.push(camera_layout);
        layouts.push(&object_layout);
        layouts.push(model_matrix_layout);
        layouts.push(geometry_layout_ro);
        let pl = device.create_pipeline_layout(&GpuPipelineLayoutDescriptor::new(&layouts));

        let vs = GpuVertexState::new(&sm);
        vs.set_entry_point("vs");

        let targets = Array::new();
        let ct = GpuColorTargetState::new(GpuTextureFormat::R32uint);
        targets.push(&ct);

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

        Ok(Self {
            pipeline,
            object_layout,
        })
    }

    pub fn object_layout(&self) -> &GpuBindGroupLayout {
        &self.object_layout
    }
}

impl ObjectPickState {
    pub fn new(device: &GpuDevice, object_layout: &GpuBindGroupLayout) -> Result<Self, JsValue> {
        let readback_buf = device.create_buffer(&{
            let d = GpuBufferDescriptor::new(
                4.0,
                gpu_buffer_usage::MAP_READ | gpu_buffer_usage::COPY_DST,
            );
            d.set_label("object_pick_readback");
            d
        })?;

        let object_id_buf = device.create_buffer(&{
            let d = GpuBufferDescriptor::new(
                32.0,
                gpu_buffer_usage::UNIFORM | gpu_buffer_usage::COPY_DST,
            );
            d.set_label("object_pick_id_buf");
            d
        })?;

        let entries = Array::new();
        entries.push(&GpuBindGroupEntry::new(
            0,
            &GpuBufferBinding::new(&object_id_buf),
        ));
        let desc = GpuBindGroupDescriptor::new(&entries, object_layout);
        desc.set_label("object_pick_id_bg");
        let object_id_bg = device.create_bind_group(&desc);

        Ok(Self {
            pick_texture: None,
            pick_view: None,
            depth_texture: None,
            depth_view: None,
            readback_buf,
            object_id_buf,
            object_id_bg,
            tex_width: 0,
            tex_height: 0,
        })
    }

    pub fn ensure_textures(
        &mut self,
        device: &GpuDevice,
        width: u32,
        height: u32,
    ) -> Result<(), JsValue> {
        if self.tex_width == width && self.tex_height == height {
            return Ok(());
        }

        let td = GpuTextureDescriptor::new(
            GpuTextureFormat::R32uint,
            &JsValue::from(extent2d(width, height)),
            gpu_texture_usage::RENDER_ATTACHMENT | gpu_texture_usage::COPY_SRC,
        );
        td.set_label("object_pick_texture");
        let tex = device.create_texture(&td)?;
        self.pick_view = Some(tex.create_view()?);
        self.pick_texture = Some(tex);

        let dd = GpuTextureDescriptor::new(
            GpuTextureFormat::Depth24plus,
            &JsValue::from(extent2d(width, height)),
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

    fn set_object_id(&self, queue: &GpuQueue, object_id: u32) {
        let bytes = object_id.to_le_bytes();
        let _ = queue.write_buffer_with_f64_and_u8_array(
            &self.object_id_buf,
            0.0,
            &Uint8Array::from(bytes.as_slice()),
        );
    }

    pub fn dispatch(
        &mut self,
        pipelines: &ObjectPickPipelines,
        device: &GpuDevice,
        queue: &GpuQueue,
        camera_bg: &GpuBindGroup,
        model_matrix_buf: &GpuBuffer,
        model_matrix_bg: &GpuBindGroup,
        geometry_layout_bg: &GpuBindGroupLayout, // not used here
        gpu_meshes: &[Option<GMesh>],
        draw_items: &[(ObjectHandle, MeshHandle, [f32; 16])],
        pixel_x: u32,
        pixel_y: u32,
        width: u32,
        height: u32,
    ) -> Result<(), JsValue> {
        let _ = geometry_layout_bg;

        self.ensure_textures(device, width, height)?;

        let pick_view = self
            .pick_view
            .as_ref()
            .ok_or_else(|| JsValue::from_str("object_pick: pick_view missing"))?;
        let depth_view = self
            .depth_view
            .as_ref()
            .ok_or_else(|| JsValue::from_str("object_pick: depth_view missing"))?;
        let pick_tex = self
            .pick_texture
            .as_ref()
            .ok_or_else(|| JsValue::from_str("object_pick: pick_texture missing"))?;

        let encoder =
            device.create_command_encoder_with_descriptor(&GpuCommandEncoderDescriptor::new());

        let color_att =
            GpuRenderPassColorAttachment::new(GpuLoadOp::Clear, GpuStoreOp::Store, pick_view);
        let clear = Array::new();
        clear.push(&JsValue::from(0u32));
        clear.push(&JsValue::from(0u32));
        clear.push(&JsValue::from(0u32));
        clear.push(&JsValue::from(0u32));
        color_att.set_clear_value(&clear);

        let color_atts = Array::new();
        color_atts.push(&color_att);

        let depth_att = GpuRenderPassDepthStencilAttachment::new(depth_view);
        depth_att.set_depth_load_op(GpuLoadOp::Clear);
        depth_att.set_depth_store_op(GpuStoreOp::Discard);
        depth_att.set_depth_clear_value(1.0);

        let pass_desc = GpuRenderPassDescriptor::new(&color_atts);
        pass_desc.set_depth_stencil_attachment(&depth_att);

        let pass = encoder.begin_render_pass(&pass_desc)?;

        pass.set_pipeline(&pipelines.pipeline);
        pass.set_bind_group(0, Some(camera_bg));
        pass.set_bind_group(2, Some(model_matrix_bg));

        for (i, (object_handle, mesh_handle, model)) in draw_items.iter().enumerate() {
            let Some(gm) = gpu_meshes
                .get(mesh_handle.0 as usize)
                .and_then(|o| o.as_ref())
            else {
                continue;
            };

            let Some(pos_bg) = gm.bind_group_ro.as_ref() else {
                continue;
            };

            self.set_object_id(queue, object_handle.0.saturating_add(1));

            let model_index = i as u32;
            let offset = model_index * 64;

            queue.write_buffer_with_f64_and_u8_array(
                model_matrix_buf,
                offset as f64,
                &Uint8Array::from(bytemuck::bytes_of(model)),
            )?;

            pass.set_bind_group(1, Some(&self.object_id_bg));
            pass.set_bind_group(3, Some(pos_bg));

            pass.draw_indexed_with_instance_count_and_first_index_and_base_vertex_and_first_instance(
                gm.index_count,
                1,
                0,
                0,
                model_index,
            );
        }

        pass.end();

        let src = web_sys::GpuTexelCopyTextureInfo::new(pick_tex);
        src.set_mip_level(0);

        let origin = Array::new();
        origin.push(&JsValue::from(pixel_x));
        origin.push(&JsValue::from(pixel_y));
        origin.push(&JsValue::from(0u32));
        src.set_origin(&origin);

        let dst = web_sys::GpuTexelCopyBufferInfo::new(&self.readback_buf);
        dst.set_offset(0.0);
        dst.set_bytes_per_row(256);

        encoder.copy_texture_to_buffer_with_gpu_extent_3d_dict(&src, &dst, &extent2d(1, 1))?;

        let cmds = Array::new();
        cmds.push(&encoder.finish());
        queue.submit(&cmds);

        Ok(())
    }

    pub fn map_readback_async(&self) -> Promise {
        self.readback_buf
            .map_async_with_u32(web_sys::gpu_map_mode::READ, 0)
    }

    pub fn finish_map_read(&self) -> Option<u32> {
        let mapped = self.readback_buf.get_mapped_range().ok()?;
        let view = js_sys::Uint32Array::new(&mapped);
        let hit = view.get_index(0);
        self.readback_buf.unmap();

        if hit == 0 { None } else { Some(hit - 1) }
    }

    pub fn pick_texture(&self) -> Option<&GpuTexture> {
        self.pick_texture.as_ref()
    }
}
