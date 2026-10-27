use crate::core::nodes::render::gmesh::GMesh;
use crate::core::nodes::render::states::outline::error::OutlineError;
use crate::core::nodes::render::states::utils::make_vertex_buffer_layouts;
use js_sys::Uint8Array;
use web_sys::{
    GpuBindGroup, GpuBindGroupDescriptor, GpuBindGroupEntry, GpuBindGroupLayout,
    GpuBindGroupLayoutDescriptor, GpuBindGroupLayoutEntry, GpuBlendComponent, GpuBlendFactor,
    GpuBlendOperation, GpuBlendState, GpuBuffer, GpuBufferBindingLayout, GpuBufferBindingType,
    GpuBufferDescriptor, GpuColorTargetState, GpuCommandEncoderDescriptor,
    GpuComputePassDescriptor, GpuComputePipeline, GpuComputePipelineDescriptor, GpuDevice,
    GpuFilterMode, GpuFragmentState, GpuIndexFormat, GpuLoadOp, GpuPipelineLayoutDescriptor,
    GpuProgrammableStage, GpuQueue, GpuRenderPassColorAttachment, GpuRenderPassDescriptor,
    GpuRenderPipeline, GpuRenderPipelineDescriptor, GpuSampler, GpuSamplerBindingLayout,
    GpuSamplerBindingType, GpuSamplerDescriptor, GpuShaderModuleDescriptor,
    GpuStorageTextureAccess, GpuStorageTextureBindingLayout, GpuStoreOp, GpuTexture,
    GpuTextureBindingLayout, GpuTextureDescriptor, GpuTextureFormat, GpuTextureSampleType,
    GpuTextureView, GpuVertexState, gpu_buffer_usage, gpu_shader_stage, gpu_texture_usage,
};

pub struct OutlineState {
    jfa_textures: [Option<GpuTexture>; 2],
    jfa_views: [Option<GpuTextureView>; 2],
    jfa_init_pipeline: Option<GpuComputePipeline>,
    jfa_step_pipeline: Option<GpuComputePipeline>,
    jfa_step_buffer: Option<GpuBuffer>,

    jfa_init_layout: Option<GpuBindGroupLayout>,
    jfa_init_bind_group: Option<GpuBindGroup>,

    jfa_step_layout: Option<GpuBindGroupLayout>,
    jfa_step_bind_groups: [Option<GpuBindGroup>; 2],

    composite_pipeline: Option<GpuRenderPipeline>,
    composite_sampler: Option<GpuSampler>,

    composite_layout: Option<GpuBindGroupLayout>,
    composite_bind_group: Option<GpuBindGroup>,

    mask_texture: Option<GpuTexture>,
    mask_view: Option<GpuTextureView>,
    mask_pipeline: Option<GpuRenderPipeline>,

    _jfa_result_slot: usize,

    outline_params_buffer: Option<GpuBuffer>,
    outline_color: [f32; 4],
    outline_px: f32,
}

impl OutlineState {
    pub fn new() -> Self {
        Self {
            jfa_textures: [None, None],
            jfa_views: [None, None],
            jfa_init_pipeline: None,
            jfa_step_pipeline: None,
            jfa_step_buffer: None,
            jfa_init_layout: None,
            jfa_init_bind_group: None,
            jfa_step_layout: None,
            jfa_step_bind_groups: [None, None],
            composite_pipeline: None,
            composite_sampler: None,
            composite_layout: None,
            composite_bind_group: None,
            mask_texture: None,
            mask_view: None,
            mask_pipeline: None,
            _jfa_result_slot: 0,
            outline_params_buffer: None,
            outline_color: [0.4, 0.631, 1.0, 1.0],
            outline_px: 0.0,
        }
    }

    fn update_jfa_bind_groups(&mut self, device: &GpuDevice) -> Result<(), OutlineError> {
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
            let entries = [
                GpuBindGroupEntry::new_with_gpu_texture_view(0, mask_view),
                GpuBindGroupEntry::new_with_gpu_texture_view(1, jfa_view0),
            ];

            let desc = GpuBindGroupDescriptor::new(&entries, layout);
            desc.set_label("jfa_init_bg");
            self.jfa_init_bind_group = Some(device.create_bind_group(&desc));
        }

        if let Some(layout) = &self.jfa_step_layout {
            let step_buf = match &self.jfa_step_buffer {
                Some(b) => b,
                None => return Ok(()),
            };

            {
                let entries = [
                    GpuBindGroupEntry::new_with_gpu_buffer(0, step_buf),
                    GpuBindGroupEntry::new_with_gpu_texture_view(1, jfa_view0), // src
                    GpuBindGroupEntry::new_with_gpu_texture_view(2, jfa_view1),
                ]; // dst

                let desc = GpuBindGroupDescriptor::new(&entries, layout);
                desc.set_label("jfa_step_bg_0_to_1");
                self.jfa_step_bind_groups[0] = Some(device.create_bind_group(&desc));
            }

            {
                let entries = [
                    GpuBindGroupEntry::new_with_gpu_buffer(0, step_buf),
                    GpuBindGroupEntry::new_with_gpu_texture_view(1, jfa_view1), // src
                    GpuBindGroupEntry::new_with_gpu_texture_view(2, jfa_view0),
                ]; // dst

                let desc = GpuBindGroupDescriptor::new(&entries, layout);
                desc.set_label("jfa_step_bg_1_to_0");
                self.jfa_step_bind_groups[1] = Some(device.create_bind_group(&desc));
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

            let entries = [
                GpuBindGroupEntry::new_with_gpu_buffer(0, params_buf),
                GpuBindGroupEntry::new_with_gpu_texture_view(1, jfa_view),
                GpuBindGroupEntry::new_with_gpu_texture_view(2, mask_view),
                GpuBindGroupEntry::new(3, sampler),
            ];

            let desc = GpuBindGroupDescriptor::new(&entries, layout);
            desc.set_label("composite_bg");
            self.composite_bind_group = Some(device.create_bind_group(&desc));
        }

        Ok(())
    }

    fn ensure_jfa_textures(
        &mut self,
        device: &GpuDevice,
        canvas_width: u32,
        canvas_height: u32,
    ) -> Result<(), OutlineError> {
        let w = canvas_width;
        let h = canvas_height;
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
            &[js_sys::Number::from(w), js_sys::Number::from(h)],
            gpu_texture_usage::RENDER_ATTACHMENT | gpu_texture_usage::TEXTURE_BINDING,
        );
        mask_desc.set_label("jfa_mask");
        let mask_tex = device.create_texture(&mask_desc)?;
        self.mask_view = Some(mask_tex.create_view()?);
        self.mask_texture = Some(mask_tex);

        // two rg32float textures for JFA ping-pong
        for i in 0..2usize {
            let jfa_desc = GpuTextureDescriptor::new(
                GpuTextureFormat::Rg32float,
                &[js_sys::Number::from(w), js_sys::Number::from(h)],
                gpu_texture_usage::STORAGE_BINDING | gpu_texture_usage::TEXTURE_BINDING,
            );
            jfa_desc.set_label(&format!("jfa_tex_{}", i));
            let jfa_tex = device.create_texture(&jfa_desc)?;
            self.jfa_views[i] = Some(jfa_tex.create_view()?);
            self.jfa_textures[i] = Some(jfa_tex);
        }

        self.jfa_init_bind_group = None;
        self.jfa_step_bind_groups = [None, None];
        self.composite_bind_group = None;

        Ok(())
    }

    fn ensure_jfa_pipelines(
        &mut self,
        device: &GpuDevice,
        swapchain_format: Option<&GpuTextureFormat>,
        camera_layout: &GpuBindGroupLayout,
        transform_layout: &GpuBindGroupLayout,
    ) -> Result<(), OutlineError> {
        if self.mask_pipeline.is_some() {
            return Ok(());
        }

        {
            let sm = device.create_shader_module(&GpuShaderModuleDescriptor::new(include_str!(
                "../../shaders/outline/jfa_mask.wgsl"
            )));
            let vs = GpuVertexState::new(&sm);
            vs.set_entry_point("vs");
            vs.set_buffers(&make_vertex_buffer_layouts());

            let targets: [js_sys::JsOption<GpuColorTargetState>; 1] =
                [js_sys::JsOption::<GpuColorTargetState>::wrap(
                    GpuColorTargetState::new(GpuTextureFormat::Rgba8unorm),
                )];
            let fs = GpuFragmentState::new(&sm, &targets);
            fs.set_entry_point("fs");

            let bgls: [js_sys::JsOption<GpuBindGroupLayout>; 2] = [
                js_sys::JsOption::wrap((*camera_layout).clone()),
                js_sys::JsOption::wrap((*transform_layout).clone()),
            ];

            let pl = device.create_pipeline_layout(&GpuPipelineLayoutDescriptor::new(&bgls));

            let desc = GpuRenderPipelineDescriptor::new(&pl, &vs);
            desc.set_fragment(&fs);
            desc.set_label("mask_pipeline");
            self.mask_pipeline = Some(device.create_render_pipeline(&desc)?);
        }

        {
            // jfa_init layout (mask -> rg32float)
            let mut entries: Vec<GpuBindGroupLayoutEntry> = Vec::with_capacity(2);

            let e0 = GpuBindGroupLayoutEntry::new(0, gpu_shader_stage::COMPUTE);
            let tl = GpuTextureBindingLayout::new();
            tl.set_sample_type(GpuTextureSampleType::Float);
            e0.set_texture(&tl);
            entries.push(e0);

            let e1 = GpuBindGroupLayoutEntry::new(1, gpu_shader_stage::COMPUTE);
            let sl = GpuStorageTextureBindingLayout::new(GpuTextureFormat::Rg32float);
            sl.set_access(GpuStorageTextureAccess::WriteOnly);
            e1.set_storage_texture(&sl);
            entries.push(e1);

            let desc = GpuBindGroupLayoutDescriptor::new(&entries);
            desc.set_label("jfa_init_layout");

            self.jfa_init_layout = Some(device.create_bind_group_layout(&desc)?);
        }

        {
            let layout = self.jfa_init_layout.as_ref().unwrap();

            let bgls: [js_sys::JsOption<GpuBindGroupLayout>; 1] =
                [js_sys::JsOption::<GpuBindGroupLayout>::wrap(
                    (*layout).clone(),
                )];

            let pl = device.create_pipeline_layout(&GpuPipelineLayoutDescriptor::new(&bgls));

            let sm = device.create_shader_module(&GpuShaderModuleDescriptor::new(include_str!(
                "../../shaders/outline/jfa_init.wgsl"
            )));
            let stage = GpuProgrammableStage::new(&sm);
            stage.set_entry_point("main");
            self.jfa_init_pipeline = Some(
                device.create_compute_pipeline(&GpuComputePipelineDescriptor::new(&pl, &stage)),
            );
        }

        {
            // jfa_step layout (uniform + src texture + dst storage texture)
            let mut entries: Vec<GpuBindGroupLayoutEntry> = Vec::with_capacity(3);

            let e0 = GpuBindGroupLayoutEntry::new(0, gpu_shader_stage::COMPUTE);
            let bl = GpuBufferBindingLayout::new();
            bl.set_type(GpuBufferBindingType::Uniform);
            e0.set_buffer(&bl);
            entries.push(e0);

            let e1 = GpuBindGroupLayoutEntry::new(1, gpu_shader_stage::COMPUTE);
            let tl = GpuTextureBindingLayout::new();
            tl.set_sample_type(GpuTextureSampleType::Float);
            e1.set_texture(&tl);
            entries.push(e1);

            let e2 = GpuBindGroupLayoutEntry::new(2, gpu_shader_stage::COMPUTE);
            let sl = GpuStorageTextureBindingLayout::new(GpuTextureFormat::Rg32float);
            sl.set_access(GpuStorageTextureAccess::WriteOnly);
            e2.set_storage_texture(&sl);
            entries.push(e2);

            let desc = GpuBindGroupLayoutDescriptor::new(&entries);
            desc.set_label("jfa_step_layout");

            self.jfa_step_layout = Some(device.create_bind_group_layout(&desc)?);
        }

        {
            let layout = self.jfa_step_layout.as_ref().unwrap();

            let bgls: [js_sys::JsOption<GpuBindGroupLayout>; 1] =
                [js_sys::JsOption::<GpuBindGroupLayout>::wrap(
                    (*layout).clone(),
                )];

            let pl = device.create_pipeline_layout(&GpuPipelineLayoutDescriptor::new(&bgls));

            let sm = device.create_shader_module(&GpuShaderModuleDescriptor::new(include_str!(
                "../../shaders/outline/jfa_step.wgsl"
            )));
            let stage = GpuProgrammableStage::new(&sm);
            stage.set_entry_point("main");
            self.jfa_step_pipeline = Some(
                device.create_compute_pipeline(&GpuComputePipelineDescriptor::new(&pl, &stage)),
            );
        }

        {
            let buf = device.create_buffer(&GpuBufferDescriptor::new(
                16,
                gpu_buffer_usage::UNIFORM | gpu_buffer_usage::COPY_DST,
            ))?;
            self.jfa_step_buffer = Some(buf);
        }

        // Composite layout: uniform + jfa_tex + mask_tex + sampler
        {
            let mut entries: Vec<GpuBindGroupLayoutEntry> = Vec::with_capacity(4);

            let e0 = GpuBindGroupLayoutEntry::new(0, gpu_shader_stage::FRAGMENT);
            let bl = GpuBufferBindingLayout::new();
            bl.set_type(GpuBufferBindingType::Uniform);
            e0.set_buffer(&bl);
            entries.push(e0);

            let e1 = GpuBindGroupLayoutEntry::new(1, gpu_shader_stage::FRAGMENT);
            let tl1 = GpuTextureBindingLayout::new();
            tl1.set_sample_type(GpuTextureSampleType::UnfilterableFloat);
            e1.set_texture(&tl1);
            entries.push(e1);

            let e2 = GpuBindGroupLayoutEntry::new(2, gpu_shader_stage::FRAGMENT);
            let tl2 = GpuTextureBindingLayout::new();
            tl2.set_sample_type(GpuTextureSampleType::Float);
            e2.set_texture(&tl2);
            entries.push(e2);

            let e3 = GpuBindGroupLayoutEntry::new(3, gpu_shader_stage::FRAGMENT);
            let sl = GpuSamplerBindingLayout::new();
            sl.set_type(GpuSamplerBindingType::Filtering);
            e3.set_sampler(&sl);
            entries.push(e3);

            let desc = GpuBindGroupLayoutDescriptor::new(&entries);
            desc.set_label("composite_layout");

            self.composite_layout = Some(device.create_bind_group_layout(&desc)?);
        }

        {
            let format =
                swapchain_format.ok_or(OutlineError::NotFound("swapchain format".into()))?;
            let layout = self.composite_layout.as_ref().unwrap();

            let bgls: [js_sys::JsOption<GpuBindGroupLayout>; 1] =
                [js_sys::JsOption::wrap((*layout).clone())];

            let pl = device.create_pipeline_layout(&GpuPipelineLayoutDescriptor::new(&bgls));

            let sm = device.create_shader_module(&GpuShaderModuleDescriptor::new(include_str!(
                "../../shaders/outline/jfa_composite.wgsl"
            )));
            let vs = GpuVertexState::new(&sm);
            vs.set_entry_point("vs");

            let target = GpuColorTargetState::new(*format);

            // Premultiplied alpha blend over existing swapchain
            let color_comp = GpuBlendComponent::new();
            color_comp.set_src_factor(GpuBlendFactor::One);
            color_comp.set_dst_factor(GpuBlendFactor::OneMinusSrcAlpha);
            color_comp.set_operation(GpuBlendOperation::Add);

            let alpha_comp = GpuBlendComponent::new();
            alpha_comp.set_src_factor(GpuBlendFactor::One);
            alpha_comp.set_dst_factor(GpuBlendFactor::OneMinusSrcAlpha);
            alpha_comp.set_operation(GpuBlendOperation::Add);

            let blend = GpuBlendState::new(&alpha_comp, &color_comp);
            target.set_blend(&blend);

            let targets: [js_sys::JsOption<GpuColorTargetState>; 1] =
                [js_sys::JsOption::wrap(target)];

            let fs = GpuFragmentState::new(&sm, &targets);
            fs.set_entry_point("fs");

            let desc = GpuRenderPipelineDescriptor::new(&pl, &vs);
            desc.set_fragment(&fs);
            desc.set_label("composite_pipeline");
            self.composite_pipeline = Some(device.create_render_pipeline(&desc)?);
        }

        // Sampler for composite
        {
            let sd = GpuSamplerDescriptor::new();
            sd.set_mag_filter(GpuFilterMode::Linear);
            sd.set_min_filter(GpuFilterMode::Linear);
            self.composite_sampler = Some(device.create_sampler_with_descriptor(&sd));
        }

        if self.outline_params_buffer.is_none() {
            let buf = device.create_buffer(&GpuBufferDescriptor::new(
                32,
                gpu_buffer_usage::UNIFORM | gpu_buffer_usage::COPY_DST,
            ))?;
            self.outline_params_buffer = Some(buf);
        }

        let _ = self.update_jfa_bind_groups(device);

        Ok(())
    }

    pub fn render_jfa_outline(
        &mut self,
        device: &GpuDevice,
        queue: &GpuQueue,
        swap_view: &GpuTextureView,
        canvas_width: u32,
        canvas_height: u32,
        swapchain_format: Option<&GpuTextureFormat>,
        camera_bind_group: &GpuBindGroup,
        camera_layout: &GpuBindGroupLayout,
        transform_bg: &GpuBindGroup,
        transform_layout: &GpuBindGroupLayout,
        object_index: u32,
        selected_mesh_indices: &[usize],
        gpu_meshes: &[Option<GMesh>],
    ) -> Result<(), OutlineError> {
        if selected_mesh_indices.is_empty() {
            return Ok(());
        }

        self.ensure_jfa_textures(device, canvas_width, canvas_height)?;
        self.ensure_jfa_pipelines(device, swapchain_format, camera_layout, transform_layout)?;
        self.update_jfa_bind_groups(device)?;

        let w = canvas_width;
        let h = canvas_height;
        if w == 0 || h == 0 {
            return Ok(());
        }

        let mask_view = self
            .mask_view
            .as_ref()
            .ok_or(OutlineError::NotFound("mask view".into()))?;

        let mask_pipeline = self
            .mask_pipeline
            .as_ref()
            .ok_or(OutlineError::NotFound("mask pipeline".into()))?;

        let encoder =
            device.create_command_encoder_with_descriptor(&GpuCommandEncoderDescriptor::new());

        // render selected mesh into mask texture
        {
            let color_att = GpuRenderPassColorAttachment::new_with_gpu_texture_view(
                GpuLoadOp::Clear,
                GpuStoreOp::Store,
                mask_view,
            );

            let clear = [
                js_sys::Number::from(0f32),
                js_sys::Number::from(0f32),
                js_sys::Number::from(0f32),
                js_sys::Number::from(0f32),
            ];

            color_att.set_clear_value(&clear);

            let color_attrs: [js_sys::JsOption<GpuRenderPassColorAttachment>; 1] =
                [js_sys::JsOption::<GpuRenderPassColorAttachment>::wrap(
                    color_att,
                )];

            let pass_desc = GpuRenderPassDescriptor::new(&color_attrs);
            let pass = encoder.begin_render_pass(&pass_desc)?;
            pass.set_pipeline(mask_pipeline);
            pass.set_bind_group(0, Some(camera_bind_group));
            pass.set_bind_group(1, Some(transform_bg));

            for &selected_idx in selected_mesh_indices {
                if let Some(Some(gm)) = gpu_meshes.get(selected_idx) {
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
                            pass.draw_indexed_with_instance_count_and_first_index_and_base_vertex_and_first_instance(
                                gm.index_count,
                                1,
                                0,
                                0,
                                object_index,
                            );
                        } else {
                            pass.draw_with_instance_count_and_first_vertex_and_first_instance(
                                gm.vertex_count,
                                1,
                                0,
                                object_index,
                            );
                        }
                    }
                }
            }
            pass.end();
        }

        // JFA init
        {
            let init_pipeline = self
                .jfa_init_pipeline
                .as_ref()
                .ok_or(OutlineError::NotFound("jfa init pipeline".into()))?;
            let init_bg = self
                .jfa_init_bind_group
                .as_ref()
                .ok_or(OutlineError::NotFound("jfa init bind group".into()))?;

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

        // JFA steps
        {
            let step_pipeline = self
                .jfa_step_pipeline
                .as_ref()
                .ok_or(OutlineError::NotFound("jfa step pipeline".into()))?
                .clone();
            let step_buf = self
                .jfa_step_buffer
                .as_ref()
                .ok_or(OutlineError::NotFound("jfa step buffer".into()))?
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
                queue.write_buffer_with_f64_and_u8_array(
                    &step_buf,
                    0.0,
                    &Uint8Array::from(step_bytes),
                )?;

                let bg_idx = if src == 0 { 0 } else { 1 };
                let bg = self.jfa_step_bind_groups[bg_idx]
                    .as_ref()
                    .ok_or(OutlineError::NotFound("jfa step bind group".into()))?;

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
        self.update_jfa_bind_groups(device)?;

        {
            let composite_pipeline = self
                .composite_pipeline
                .as_ref()
                .ok_or(OutlineError::NotFound("composite pipeline".into()))?;
            let bg = self
                .composite_bind_group
                .as_ref()
                .ok_or(OutlineError::NotFound("composite bind group".into()))?;

            let [r, g, b, a] = self.outline_color;
            let farr = [self.outline_px, w as f32, h as f32, 0.0f32, r, g, b, a];
            let params_buf = self
                .outline_params_buffer
                .as_ref()
                .ok_or(OutlineError::NotFound("outline params buffer".into()))?;

            queue.write_buffer_with_f64_and_u8_array(
                params_buf,
                0.0,
                &Uint8Array::from(bytemuck::cast_slice::<f32, u8>(&farr)),
            )?;

            let color_att = GpuRenderPassColorAttachment::new_with_gpu_texture_view(
                GpuLoadOp::Load,
                GpuStoreOp::Store,
                swap_view,
            );
            let color_attrs: [js_sys::JsOption<GpuRenderPassColorAttachment>; 1] =
                [js_sys::JsOption::<GpuRenderPassColorAttachment>::wrap(
                    color_att,
                )];

            let pass_desc = GpuRenderPassDescriptor::new(&color_attrs);

            let pass = encoder.begin_render_pass(&pass_desc)?;
            pass.set_pipeline(composite_pipeline);
            pass.set_bind_group(0, Some(bg));
            pass.draw(3);
            pass.end();
        }

        let command_buffer = encoder.finish();
        queue.submit(&[command_buffer]);

        Ok(())
    }

    pub fn set_outline_params(
        &mut self,
        outline_px: f32,
        r: f32,
        g: f32,
        b: f32,
        a: f32,
    ) -> Result<(), OutlineError> {
        self.outline_px = outline_px;
        self.outline_color = [r, g, b, a];
        Ok(())
    }

    pub fn reset_for_canvas_resize(&mut self) {
        self.mask_texture = None;
        self.mask_view = None;
        self.jfa_textures = [None, None];
        self.jfa_views = [None, None];
        self.jfa_init_bind_group = None;
        self.jfa_step_bind_groups = [None, None];
        self.composite_bind_group = None;
    }
}
