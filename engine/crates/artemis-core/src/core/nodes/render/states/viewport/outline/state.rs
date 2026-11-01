use crate::core::nodes::render::gmesh::GMesh;
use crate::core::nodes::render::states::utils::make_vertex_buffer_layouts;
use crate::core::nodes::render::states::viewport::outline::error::OutlineError;
use js_sys::Uint8Array;
use web_sys::{
    GpuBindGroup, GpuBindGroupDescriptor, GpuBindGroupEntry, GpuBindGroupLayout,
    GpuBindGroupLayoutDescriptor, GpuBindGroupLayoutEntry, GpuBlendComponent, GpuBlendFactor,
    GpuBlendOperation, GpuBlendState, GpuBuffer, GpuBufferBindingLayout, GpuBufferBindingType,
    GpuBufferDescriptor, GpuColorTargetState, GpuCommandEncoderDescriptor, GpuCompareFunction,
    GpuDepthStencilState, GpuDevice, GpuFragmentState, GpuIndexFormat, GpuLoadOp,
    GpuMultisampleState, GpuPipelineLayoutDescriptor, GpuPrimitiveState, GpuQueue,
    GpuRenderPassColorAttachment, GpuRenderPassDepthStencilAttachment, GpuRenderPassDescriptor,
    GpuRenderPipeline, GpuRenderPipelineDescriptor, GpuShaderModuleDescriptor, GpuStoreOp,
    GpuTexture, GpuTextureBindingLayout, GpuTextureDescriptor, GpuTextureFormat,
    GpuTextureSampleType, GpuTextureView, GpuVertexState, gpu_buffer_usage, gpu_shader_stage,
    gpu_texture_usage,
};

pub struct OutlineState {
    // Resolved, single-sample R8 mask.
    mask_texture: Option<GpuTexture>,
    mask_view: Option<GpuTextureView>,

    // Multisampled R8 mask used when the viewport uses MSAA.
    mask_msaa_texture: Option<GpuTexture>,
    mask_msaa_view: Option<GpuTextureView>,

    mask_width: u32,
    mask_height: u32,
    mask_sample_count: u32,

    // Mask rendering pipeline.
    mask_pipeline: Option<GpuRenderPipeline>,
    mask_pipeline_sample_count: Option<u32>,

    // Composite pipeline and layout.
    composite_layout: Option<GpuBindGroupLayout>,
    composite_pipeline: Option<GpuRenderPipeline>,
    composite_bind_group: Option<GpuBindGroup>,

    // Per-viewport parameters.
    outline_params_buffer: Option<GpuBuffer>,
}

impl OutlineState {
    pub fn new() -> Self {
        Self {
            mask_texture: None,
            mask_view: None,

            mask_msaa_texture: None,
            mask_msaa_view: None,

            mask_width: 0,
            mask_height: 0,
            mask_sample_count: 0,

            mask_pipeline: None,
            mask_pipeline_sample_count: None,

            composite_layout: None,
            composite_pipeline: None,
            composite_bind_group: None,

            outline_params_buffer: None,
        }
    }

    fn destroy_targets(&mut self) {
        // Drop every object referencing the textures before destroying them.
        self.composite_bind_group = None;

        self.mask_view = None;
        self.mask_msaa_view = None;

        if let Some(texture) = self.mask_msaa_texture.take() {
            texture.destroy();
        }

        if let Some(texture) = self.mask_texture.take() {
            texture.destroy();
        }

        self.mask_width = 0;
        self.mask_height = 0;
        self.mask_sample_count = 0;
    }

    pub fn reset_for_canvas_resize(&mut self) {
        self.destroy_targets();
    }

    // Called when the canvas format or viewport pipeline configuration changes.
    // The textures and parameter buffer can remain allocated.
    pub fn invalidate_pipelines(&mut self) {
        self.composite_bind_group = None;

        self.mask_pipeline = None;
        self.mask_pipeline_sample_count = None;

        self.composite_pipeline = None;
        self.composite_layout = None;
    }

    pub fn destroy(&mut self) {
        self.destroy_targets();
        self.invalidate_pipelines();

        if let Some(buffer) = self.outline_params_buffer.take() {
            buffer.destroy();
        }
    }

    fn ensure_targets(
        &mut self,
        device: &GpuDevice,
        viewport_id: u32,
        width: u32,
        height: u32,
        sample_count: u32,
    ) -> Result<(), OutlineError> {
        if width == 0 || height == 0 {
            return Ok(());
        }

        let targets_exist = self.mask_texture.is_some()
            && self.mask_view.is_some()
            && if sample_count > 1 {
                self.mask_msaa_texture.is_some() && self.mask_msaa_view.is_some()
            } else {
                self.mask_msaa_texture.is_none() && self.mask_msaa_view.is_none()
            };

        let dimensions_match = self.mask_width == width
            && self.mask_height == height
            && self.mask_sample_count == sample_count;

        if targets_exist && dimensions_match {
            return Ok(());
        }

        // Destroy the previous viewport-specific allocations.
        self.destroy_targets();

        let resolved_desc = GpuTextureDescriptor::new(
            GpuTextureFormat::R8unorm,
            &[js_sys::Number::from(width), js_sys::Number::from(height)],
            gpu_texture_usage::RENDER_ATTACHMENT | gpu_texture_usage::TEXTURE_BINDING,
        );

        resolved_desc.set_label(&format!("outline_mask_resolved_vp{}", viewport_id));

        let resolved_texture = device.create_texture(&resolved_desc)?;
        let resolved_view = resolved_texture.create_view()?;

        self.mask_texture = Some(resolved_texture);
        self.mask_view = Some(resolved_view);

        // If the scene uses MSAA, the mask pass must use the same sample
        // count as the viewport's depth attachment.
        if sample_count > 1 {
            let msaa_desc = GpuTextureDescriptor::new(
                GpuTextureFormat::R8unorm,
                &[js_sys::Number::from(width), js_sys::Number::from(height)],
                gpu_texture_usage::RENDER_ATTACHMENT,
            );

            msaa_desc.set_sample_count(sample_count);
            msaa_desc.set_label(&format!("outline_mask_msaa_vp{}", viewport_id));

            let msaa_texture = device.create_texture(&msaa_desc)?;
            let msaa_view = msaa_texture.create_view()?;

            self.mask_msaa_texture = Some(msaa_texture);
            self.mask_msaa_view = Some(msaa_view);
        }

        self.mask_width = width;
        self.mask_height = height;
        self.mask_sample_count = sample_count;

        Ok(())
    }

    fn ensure_pipelines(
        &mut self,
        device: &GpuDevice,
        swapchain_format: &GpuTextureFormat,
        camera_layout: &GpuBindGroupLayout,
        transform_layout: &GpuBindGroupLayout,
        sample_count: u32,
    ) -> Result<(), OutlineError> {
        // The mask pipeline is tied to the viewport's MSAA sample count.
        if self.mask_pipeline_sample_count != Some(sample_count) {
            self.mask_pipeline = None;
            self.mask_pipeline_sample_count = None;
        }

        if self.mask_pipeline.is_none() {
            let shader = device.create_shader_module(&GpuShaderModuleDescriptor::new(
                include_str!("shaders/outline_mask.wgsl"),
            ));

            let vs = GpuVertexState::new(&shader);
            vs.set_entry_point("vs");
            vs.set_buffers(&make_vertex_buffer_layouts());

            let target = GpuColorTargetState::new(GpuTextureFormat::R8unorm);

            let targets: [js_sys::JsOption<GpuColorTargetState>; 1] =
                [js_sys::JsOption::wrap(target)];

            let fs = GpuFragmentState::new(&shader, &targets);
            fs.set_entry_point("fs");

            let layouts: [js_sys::JsOption<GpuBindGroupLayout>; 2] = [
                js_sys::JsOption::wrap(camera_layout.clone()),
                js_sys::JsOption::wrap(transform_layout.clone()),
            ];

            let pipeline_layout =
                device.create_pipeline_layout(&GpuPipelineLayoutDescriptor::new(&layouts));

            // Match the sample count of the mask color attachment and
            // the viewport depth attachment.
            let multisample = GpuMultisampleState::new();
            multisample.set_count(sample_count);

            // The selected object's depth must be compared against the
            // already-rendered scene depth.
            //
            // LessEqual allows the selected object's fragments to pass
            // against their own depth values without writing depth again.
            let depth = GpuDepthStencilState::new(GpuTextureFormat::Depth24plus);
            depth.set_depth_write_enabled(false);
            depth.set_depth_compare(GpuCompareFunction::LessEqual);

            let descriptor = GpuRenderPipelineDescriptor::new(&pipeline_layout, &vs);

            descriptor.set_fragment(&fs);
            descriptor.set_primitive(&GpuPrimitiveState::new());
            descriptor.set_multisample(&multisample);
            descriptor.set_depth_stencil(&depth);
            descriptor.set_label("outline_mask_pipeline");

            self.mask_pipeline = Some(device.create_render_pipeline(&descriptor)?);

            self.mask_pipeline_sample_count = Some(sample_count);
        }

        // Composite bind-group layout

        if self.composite_layout.is_none() {
            let mut entries: Vec<GpuBindGroupLayoutEntry> = Vec::with_capacity(2);

            let params_entry = GpuBindGroupLayoutEntry::new(0, gpu_shader_stage::FRAGMENT);

            let buffer_layout = GpuBufferBindingLayout::new();
            buffer_layout.set_type(GpuBufferBindingType::Uniform);
            params_entry.set_buffer(&buffer_layout);

            entries.push(params_entry);

            let mask_entry = GpuBindGroupLayoutEntry::new(1, gpu_shader_stage::FRAGMENT);

            let texture_layout = GpuTextureBindingLayout::new();

            // Use textureLoad, so no sampler is necessary.
            texture_layout.set_sample_type(GpuTextureSampleType::Float);

            mask_entry.set_texture(&texture_layout);
            entries.push(mask_entry);

            let layout_desc = GpuBindGroupLayoutDescriptor::new(&entries);

            layout_desc.set_label("outline_composite_layout");

            self.composite_layout = Some(device.create_bind_group_layout(&layout_desc)?);
        }

        // Composite pipeline

        if self.composite_pipeline.is_none() {
            let layout = self
                .composite_layout
                .as_ref()
                .ok_or(OutlineError::NotFound("composite layout".into()))?;

            let layouts: [js_sys::JsOption<GpuBindGroupLayout>; 1] =
                [js_sys::JsOption::wrap(layout.clone())];

            let pipeline_layout =
                device.create_pipeline_layout(&GpuPipelineLayoutDescriptor::new(&layouts));

            let shader = device.create_shader_module(&GpuShaderModuleDescriptor::new(
                include_str!("shaders/outline_composite.wgsl"),
            ));

            let vs = GpuVertexState::new(&shader);
            vs.set_entry_point("vs");

            let target = GpuColorTargetState::new(*swapchain_format);

            // The composite shader outputs premultiplied alpha.
            let color_component = GpuBlendComponent::new();
            color_component.set_src_factor(GpuBlendFactor::One);
            color_component.set_dst_factor(GpuBlendFactor::OneMinusSrcAlpha);
            color_component.set_operation(GpuBlendOperation::Add);

            let alpha_component = GpuBlendComponent::new();
            alpha_component.set_src_factor(GpuBlendFactor::One);
            alpha_component.set_dst_factor(GpuBlendFactor::OneMinusSrcAlpha);
            alpha_component.set_operation(GpuBlendOperation::Add);

            let blend = GpuBlendState::new(&alpha_component, &color_component);

            target.set_blend(&blend);

            let targets: [js_sys::JsOption<GpuColorTargetState>; 1] =
                [js_sys::JsOption::wrap(target)];

            let fs = GpuFragmentState::new(&shader, &targets);
            fs.set_entry_point("fs");

            let descriptor = GpuRenderPipelineDescriptor::new(&pipeline_layout, &vs);

            descriptor.set_fragment(&fs);
            descriptor.set_primitive(&GpuPrimitiveState::new());
            descriptor.set_label("outline_composite_pipeline");

            self.composite_pipeline = Some(device.create_render_pipeline(&descriptor)?);
        }

        // Per-viewport parameter buffer

        if self.outline_params_buffer.is_none() {
            let descriptor = GpuBufferDescriptor::new(
                32,
                gpu_buffer_usage::UNIFORM | gpu_buffer_usage::COPY_DST,
            );

            descriptor.set_label("outline_params");

            self.outline_params_buffer = Some(device.create_buffer(&descriptor)?);
        }

        Ok(())
    }

    fn ensure_composite_bind_group(&mut self, device: &GpuDevice) -> Result<(), OutlineError> {
        if self.composite_bind_group.is_some() {
            return Ok(());
        }

        let layout = self
            .composite_layout
            .as_ref()
            .ok_or(OutlineError::NotFound("composite layout".into()))?;

        let params_buffer = self
            .outline_params_buffer
            .as_ref()
            .ok_or(OutlineError::NotFound("outline params buffer".into()))?;

        let mask_view = self
            .mask_view
            .as_ref()
            .ok_or(OutlineError::NotFound("resolved mask view".into()))?;

        let entries = [
            GpuBindGroupEntry::new_with_gpu_buffer(0, params_buffer),
            GpuBindGroupEntry::new_with_gpu_texture_view(1, mask_view),
        ];

        let descriptor = GpuBindGroupDescriptor::new(&entries, layout);

        descriptor.set_label("outline_composite_bind_group");

        self.composite_bind_group = Some(device.create_bind_group(&descriptor));

        Ok(())
    }

    pub fn render_outline(
        &mut self,
        device: &GpuDevice,
        queue: &GpuQueue,
        viewport_id: u32,
        swap_view: &GpuTextureView,
        depth_view: &GpuTextureView,
        canvas_width: u32,
        canvas_height: u32,
        sample_count: u32,
        swapchain_format: &GpuTextureFormat,
        camera_bind_group: &GpuBindGroup,
        camera_layout: &GpuBindGroupLayout,
        transform_bind_group: &GpuBindGroup,
        transform_layout: &GpuBindGroupLayout,
        object_index: u32,
        selected_mesh_indices: &[usize],
        gpu_meshes: &[Option<GMesh>],
        outline_px: f32,
        outline_color: [f32; 4],
    ) -> Result<(), OutlineError> {
        if canvas_width == 0
            || canvas_height == 0
            || outline_px <= 0.0
            || selected_mesh_indices.is_empty()
        {
            return Ok(());
        }

        self.ensure_pipelines(
            device,
            swapchain_format,
            camera_layout,
            transform_layout,
            sample_count,
        )?;
        self.ensure_targets(
            device,
            viewport_id,
            canvas_width,
            canvas_height,
            sample_count,
        )?;
        self.ensure_composite_bind_group(device)?;

        let params_buffer = self
            .outline_params_buffer
            .as_ref()
            .ok_or(OutlineError::NotFound("outline params buffer".into()))?;

        let [r, g, b, a] = outline_color;

        let params: [f32; 8] = [outline_px, 0.0, 0.0, 0.0, r, g, b, a];

        queue.write_buffer_with_f64_and_u8_array(
            params_buffer,
            0.0,
            &Uint8Array::from(bytemuck::cast_slice::<f32, u8>(&params)),
        )?;

        let mask_view = self
            .mask_view
            .as_ref()
            .ok_or(OutlineError::NotFound("resolved mask view".into()))?;

        let mask_color_view = if sample_count > 1 {
            self.mask_msaa_view
                .as_ref()
                .ok_or(OutlineError::NotFound("multisampled mask view".into()))?
        } else {
            mask_view
        };

        let mask_pipeline = self
            .mask_pipeline
            .as_ref()
            .ok_or(OutlineError::NotFound("mask pipeline".into()))?;

        let encoder =
            device.create_command_encoder_with_descriptor(&GpuCommandEncoderDescriptor::new());

        // Pass 1: Render selected geometry into the R8 mask
        {
            let color_attachment = GpuRenderPassColorAttachment::new_with_gpu_texture_view(
                GpuLoadOp::Clear,
                GpuStoreOp::Store,
                mask_color_view,
            );

            let clear = [
                js_sys::Number::from(0.0f32),
                js_sys::Number::from(0.0f32),
                js_sys::Number::from(0.0f32),
                js_sys::Number::from(0.0f32),
            ];

            color_attachment.set_clear_value(&clear);

            // Resolve the MSAA mask into the single-sample texture.
            if sample_count > 1 {
                color_attachment.set_resolve_target_gpu_texture_view(mask_view);
            }

            let color_attachments: [js_sys::JsOption<GpuRenderPassColorAttachment>; 1] =
                [js_sys::JsOption::wrap(color_attachment)];

            // Reuse the scene depth buffer.
            // Do not clear it and do not write to it.
            let depth_attachment =
                GpuRenderPassDepthStencilAttachment::new_with_gpu_texture_view(depth_view);

            depth_attachment.set_depth_load_op(GpuLoadOp::Load);
            depth_attachment.set_depth_store_op(GpuStoreOp::Store);

            let pass_descriptor = GpuRenderPassDescriptor::new(&color_attachments);

            pass_descriptor.set_depth_stencil_attachment(&depth_attachment);

            let pass = encoder.begin_render_pass(&pass_descriptor)?;

            pass.set_pipeline(mask_pipeline);
            pass.set_bind_group(0, Some(camera_bind_group));
            pass.set_bind_group(1, Some(transform_bind_group));

            for &selected_idx in selected_mesh_indices {
                let Some(Some(mesh)) = gpu_meshes.get(selected_idx) else {
                    continue;
                };

                let (Some(position), Some(normal), Some(uv)) =
                    (&mesh.position_buffer, &mesh.normal_buffer, &mesh.uv_buffer)
                else {
                    continue;
                };

                pass.set_vertex_buffer(0, Some(position));
                pass.set_vertex_buffer(1, Some(normal));
                pass.set_vertex_buffer(2, Some(uv));

                if let Some(index_buffer) = &mesh.index_buffer {
                    pass.set_index_buffer_with_f64_and_f64(
                        index_buffer,
                        GpuIndexFormat::Uint32,
                        0.0,
                        (mesh.index_count * 4) as f64,
                    );

                    pass.draw_indexed_with_instance_count_and_first_index_and_base_vertex_and_first_instance(
                        mesh.index_count,
                        1,
                        0,
                        0,
                        object_index,
                    );
                } else {
                    pass.draw_with_instance_count_and_first_vertex_and_first_instance(
                        mesh.vertex_count,
                        1,
                        0,
                        object_index,
                    );
                }
            }

            pass.end();
        }

        // Pass 2: Composite the outline over the resolved scene
        {
            let composite_pipeline = self
                .composite_pipeline
                .as_ref()
                .ok_or(OutlineError::NotFound("composite pipeline".into()))?;

            let composite_bind_group = self
                .composite_bind_group
                .as_ref()
                .ok_or(OutlineError::NotFound("composite bind group".into()))?;

            let color_attachment = GpuRenderPassColorAttachment::new_with_gpu_texture_view(
                GpuLoadOp::Load,
                GpuStoreOp::Store,
                swap_view,
            );

            let color_attachments: [js_sys::JsOption<GpuRenderPassColorAttachment>; 1] =
                [js_sys::JsOption::wrap(color_attachment)];

            let pass_descriptor = GpuRenderPassDescriptor::new(&color_attachments);

            let pass = encoder.begin_render_pass(&pass_descriptor)?;

            pass.set_pipeline(composite_pipeline);
            pass.set_bind_group(0, Some(composite_bind_group));
            pass.draw(3);

            pass.end();
        }

        let command_buffer = encoder.finish();
        queue.submit(&[command_buffer]);

        Ok(())
    }
}

impl Drop for OutlineState {
    fn drop(&mut self) {
        self.destroy();
    }
}
