use crate::core::debugging::overlay2d::{DrawList, Overlay2dPass};
use crate::core::debugging::tex_inspector::TexInspector;
use crate::core::mesh::Mesh;
use crate::core::nodes::gpu::context::utils::{
    MODEL_MATRIX_BYTES, make_vertex_buffer_layouts, pack_camera_uniform,
};
use crate::core::nodes::gpu::context::{geometry, outline, overlay, shading, viewport};
use crate::core::nodes::types::OpCode;
use crate::core::picking::mesh_elements::render::render_overlay;
use crate::core::picking::mesh_elements::state::OverlayMode;
use crate::core::shading::shading::ShadingMode;
use crate::core::shading::wgsl::{assemble_shader, mode_needs_group1};
use artemis_plugin_api::{MeshHandle, ObjectHandle};
use glam::Mat4;
use js_sys::{Array, Promise, Uint8Array};
use std::collections::HashMap;
use wasm_bindgen::JsValue;
use web_sys::{
    GpuBindGroup, GpuBindGroupDescriptor, GpuBindGroupEntry, GpuBindGroupLayout,
    GpuBindGroupLayoutDescriptor, GpuBindGroupLayoutEntry, GpuBuffer, GpuBufferBinding,
    GpuBufferBindingLayout, GpuBufferBindingType, GpuBufferDescriptor, GpuCanvasContext,
    GpuColorDict, GpuColorTargetState, GpuCommandEncoderDescriptor, GpuCompareFunction,
    GpuDepthStencilState, GpuDevice, GpuFragmentState, GpuIndexFormat, GpuLoadOp,
    GpuMultisampleState, GpuPipelineLayoutDescriptor, GpuPrimitiveState, GpuQueue,
    GpuRenderPassColorAttachment, GpuRenderPassDepthStencilAttachment, GpuRenderPassDescriptor,
    GpuRenderPipeline, GpuRenderPipelineDescriptor, GpuShaderModuleDescriptor, GpuStoreOp,
    GpuTextureFormat, GpuTextureView, GpuVertexState, gpu_buffer_usage, gpu_shader_stage,
};

pub struct GpuContext {
    device: GpuDevice,
    queue: GpuQueue,

    geometry: geometry::GeometryState,
    shading: shading::ShadingState,
    overlay: overlay::OverlayState,
    outline: outline::OutlineState,

    viewports: HashMap<u32, viewport::ViewportState>,

    render_pipelines: HashMap<ShadingMode, GpuRenderPipeline>,

    selected_handle: Option<ObjectHandle>,
    object_overlay_modes: HashMap<ObjectHandle, u8>,
    edit_mode: bool,

    model_matrix_layout: GpuBindGroupLayout,
    model_matrix_buffer: GpuBuffer,
    model_matrix_bind_group: GpuBindGroup,

    debug_overlay: Option<Overlay2dPass>,
    pub debug_draw_list: DrawList,
    pub tex_inspector: TexInspector,
}

impl GpuContext {
    pub fn new(device: GpuDevice, queue: GpuQueue) -> Result<Self, JsValue> {
        let model_matrix_layout = {
            let entries = Array::new();
            let e = GpuBindGroupLayoutEntry::new(0, gpu_shader_stage::VERTEX);

            let bl = GpuBufferBindingLayout::new();
            bl.set_type(GpuBufferBindingType::ReadOnlyStorage);
            bl.set_min_binding_size(64.0);

            e.set_buffer(&bl);
            entries.push(&e);

            let desc = GpuBindGroupLayoutDescriptor::new(&entries);
            desc.set_label("model_matrix_layout");
            device.create_bind_group_layout(&desc)
        }?;

        const INITIAL_MODEL_CAPACITY: u32 = 256;

        let model_matrix_buffer = device.create_buffer(&GpuBufferDescriptor::new(
            MODEL_MATRIX_BYTES as f64 * INITIAL_MODEL_CAPACITY as f64,
            gpu_buffer_usage::STORAGE | gpu_buffer_usage::COPY_DST,
        ))?;

        let model_entries = Array::new();
        let model_binding = GpuBufferBinding::new(&model_matrix_buffer);
        model_binding.set_size((MODEL_MATRIX_BYTES as f64) * (INITIAL_MODEL_CAPACITY as f64));
        model_entries.push(&GpuBindGroupEntry::new(0, &model_binding));

        let model_bg_desc = GpuBindGroupDescriptor::new(&model_entries, &model_matrix_layout);
        model_bg_desc.set_label("model_matrix_bg");
        let model_matrix_bind_group = device.create_bind_group(&model_bg_desc);

        Ok(Self {
            geometry: geometry::GeometryState::new(&device)?,
            overlay: overlay::OverlayState::new(),
            outline: outline::OutlineState::new(),
            shading: shading::ShadingState::new(),
            viewports: HashMap::new(),
            device,
            queue,
            render_pipelines: HashMap::new(),
            selected_handle: None,
            object_overlay_modes: HashMap::new(),
            edit_mode: false,
            model_matrix_layout,
            model_matrix_buffer,
            model_matrix_bind_group,
            debug_overlay: None,
            debug_draw_list: DrawList::new(),
            tex_inspector: TexInspector::new(),
        })
    }

    fn ensure_viewport(&mut self, viewport_id: u32) -> Result<(), JsValue> {
        if self.viewports.contains_key(&viewport_id) {
            return Ok(());
        }

        let viewport = viewport::ViewportState::new(&self.device)?;
        self.viewports.insert(viewport_id, viewport);
        Ok(())
    }

    pub fn viewport_mut(
        &mut self,
        viewport_id: u32,
    ) -> Result<&mut viewport::ViewportState, JsValue> {
        self.viewports
            .get_mut(&viewport_id)
            .ok_or_else(|| JsValue::from_str(&format!("viewport {} not initialized", viewport_id)))
    }

    pub fn viewport_ref(&self, viewport_id: u32) -> Result<&viewport::ViewportState, JsValue> {
        self.viewports
            .get(&viewport_id)
            .ok_or_else(|| JsValue::from_str(&format!("viewport {} not initialized", viewport_id)))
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
        self.geometry.set_mesh_buffers(
            &self.device,
            handle,
            pos,
            norm,
            uv,
            index,
            vertex_count,
            index_count,
        );
    }

    pub fn set_selected_handle(&mut self, object_handle: Option<ObjectHandle>) {
        self.selected_handle = object_handle;
    }

    pub fn set_canvas_context(
        &mut self,
        viewport_id: u32,
        ctx: GpuCanvasContext,
        format: GpuTextureFormat,
        width: u32,
        height: u32,
    ) -> Result<(), JsValue> {
        self.ensure_viewport(viewport_id)?;

        let device = self.device.clone();
        let active_mode = self.shading.active_mode();
        let should_ensure_pipeline =
            !mode_needs_group1(active_mode) || self.shading.matcap_layout().is_some();

        let viewport = self.viewport_mut(viewport_id)?;
        viewport.set_canvas_context(&device, ctx, format, width, height)?;

        if should_ensure_pipeline {
            self.ensure_pipeline(viewport_id, active_mode)?;
        }

        self.ensure_debug_overlay(format)?;

        Ok(())
    }

    pub fn set_grid_visible(&mut self, viewport_id: u32, visible: bool) -> Result<(), JsValue> {
        self.ensure_viewport(viewport_id)?;
        self.viewport_mut(viewport_id)?.set_grid_visible(visible);
        Ok(())
    }

    pub fn get_grid_visible(&self, viewport_id: u32) -> bool {
        self.viewports
            .get(&viewport_id)
            .map(|v| v.get_grid_visible())
            .unwrap_or(true)
    }

    pub fn on_canvas_resize(
        &mut self,
        viewport_id: u32,
        width: u32,
        height: u32,
    ) -> Result<(), JsValue> {
        self.ensure_viewport(viewport_id)?;
        let device = self.device.clone();

        self.viewport_mut(viewport_id)?
            .on_canvas_resize(&device, width, height)?;

        // Force outline resources to be recreated for the new size
        self.outline.reset_for_canvas_resize();

        Ok(())
    }

    /// Switch shading mode at runtime. Compiles the pipeline on first use.
    pub fn set_shading_mode(&mut self, mode: ShadingMode) {
        self.shading.set_shading_mode(mode);
    }

    pub fn set_edit_mode(&mut self, active: bool) {
        self.edit_mode = active;
    }

    pub fn render_frame(
        &mut self,
        viewport_id: u32,
        proj: &[f32; 16],
        view: &[f32; 16],
        draw_items: &[(ObjectHandle, MeshHandle, [f32; 16])],
    ) -> Result<(), JsValue> {
        self.ensure_viewport(viewport_id)?;
        let active_mode = self.shading.active_mode();
        self.ensure_pipeline(viewport_id, active_mode)?;

        let viewport = self.viewport_ref(viewport_id)?;

        let canvas_ctx = viewport
            .canvas_context()
            .ok_or_else(|| JsValue::from_str("canvas context not set"))?;

        let pipeline = self
            .render_pipelines
            .get(&active_mode)
            .ok_or_else(|| JsValue::from_str("pipeline not ready"))?;

        let camera_bg = viewport.camera_bind_group()?;

        let canvas_width = viewport.canvas_width();
        let canvas_height = viewport.canvas_height();

        let cam = pack_camera_uniform(
            Mat4::from_cols_array(view),
            Mat4::from_cols_array(proj),
            canvas_width as f32,
            canvas_height as f32,
        );

        let camera_buffer = viewport.camera_buffer();
        self.queue.write_buffer_with_f64_and_u8_array(
            camera_buffer,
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

            let sample_count = viewport.sample_count();

            // Grid pass
            let inv_vp = (Mat4::from_cols_array(proj) * Mat4::from_cols_array(view))
                .inverse()
                .to_cols_array();
            viewport.write_uniform(&self.queue, &inv_vp, 0.5)?;

            let grid_target = if sample_count > 1 {
                viewport
                    .msaa_color_view()
                    .ok_or_else(|| JsValue::from_str("MSAA color view missing"))?
            } else {
                &swap_view
            };

            let grid_att =
                GpuRenderPassColorAttachment::new(GpuLoadOp::Clear, GpuStoreOp::Store, grid_target);
            grid_att.set_clear_value(&GpuColorDict::new(0.0, 0.0, 0.0, 1.0));

            let grid_atts = Array::new();
            grid_atts.push(&grid_att);

            let grid_pass = encoder.begin_render_pass(&GpuRenderPassDescriptor::new(&grid_atts))?;
            grid_pass.set_pipeline(viewport.grid_pipeline()?);
            grid_pass.set_bind_group(0, Some(viewport.grid_bind_group()));
            grid_pass.draw(3u32);
            grid_pass.end();

            // Load color, clear depth so objects occlude the grid.
            let color_att = if sample_count > 1 {
                let msaa_view = viewport
                    .msaa_color_view()
                    .ok_or_else(|| JsValue::from_str("MSAA color view missing"))?;
                let att = GpuRenderPassColorAttachment::new(
                    GpuLoadOp::Load,
                    GpuStoreOp::Store,
                    msaa_view,
                );
                att.set_resolve_target(&swap_view);
                att
            } else {
                GpuRenderPassColorAttachment::new(GpuLoadOp::Load, GpuStoreOp::Store, &swap_view)
            };

            let color_atts = Array::new();
            color_atts.push(&color_att);

            let geom_depth_view = if sample_count > 1 {
                viewport
                    .msaa_depth_view()
                    .ok_or_else(|| JsValue::from_str("MSAA depth view missing"))?
            } else {
                viewport
                    .depth_view()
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

            let matcap_bind_group = self.shading.matcap_bind_group();

            if mode_needs_group1(active_mode) {
                if let Some(bg2) = matcap_bind_group {
                    pass.set_bind_group(2, Some(bg2));
                }
            }

            pass.set_bind_group(1, Some(&self.model_matrix_bind_group));

            for (i, (_, mesh_handle, model)) in draw_items.iter().enumerate() {
                let model_index = i as u32;
                let offset = model_index * MODEL_MATRIX_BYTES;

                self.queue.write_buffer_with_f64_and_u8_array(
                    &self.model_matrix_buffer,
                    offset as f64,
                    &Uint8Array::from(bytemuck::bytes_of(model)),
                )?;

                let Some(gm) = self.geometry.mesh(*mesh_handle) else {
                    continue;
                };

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
                    pass.draw_indexed_with_instance_count_and_first_index_and_base_vertex_and_first_instance(
                        gm.index_count,
                        1,
                        0,
                        0,
                        model_index,
                    );
                } else {
                    pass.draw_with_instance_count_and_first_vertex_and_first_instance(
                        gm.vertex_count,
                        1,
                        0,
                        model_index,
                    );
                }
            }

            pass.end();

            let cmds = Array::new();
            cmds.push(&encoder.finish());
            self.queue.submit(&cmds);
        }

        if self.edit_mode {
            if let Some(pipelines) = self.overlay.overlay_pipelines() {
                let handle_indices: Vec<usize> = match crate::display_mesh_handle() {
                    Some(sel) if self.overlay.overlay_handle(sel as usize).is_some() => {
                        vec![sel as usize]
                    }
                    _ => vec![],
                };

                let camera_bg = viewport.camera_bind_group()?;

                let (overlay_color_view, overlay_depth_view) = if viewport.sample_count() > 1 {
                    (
                        viewport
                            .msaa_color_view()
                            .ok_or_else(|| JsValue::from_str("MSAA color view missing"))?,
                        viewport
                            .msaa_depth_view()
                            .ok_or_else(|| JsValue::from_str("MSAA depth view missing"))?,
                    )
                } else {
                    (
                        &swap_view, // non-MSAA path
                        viewport
                            .depth_view()
                            .ok_or_else(|| JsValue::from_str("depth view missing"))?,
                    )
                };

                for idx in handle_indices {
                    let handle = match self.overlay.overlay_handle(idx) {
                        Some(h) => h,
                        None => continue,
                    };

                    let gm = match self.geometry.meshes().get(idx).and_then(|o| o.as_ref()) {
                        Some(g) => g,
                        None => continue,
                    };

                    let pos_buf = match gm.position_buffer.as_ref() {
                        Some(b) => b,
                        None => continue,
                    };

                    let resolve = if viewport.sample_count() > 1 {
                        Some(&swap_view)
                    } else {
                        None
                    };

                    let model_index = draw_items
                        .iter()
                        .position(|(_, mh, _)| mh.0 as usize == idx)
                        .map(|i| i as u32)
                        .unwrap_or(0);

                    let _ = render_overlay(
                        handle,
                        pipelines,
                        &self.queue,
                        &self.device,
                        overlay_color_view,
                        overlay_depth_view,
                        camera_bg,
                        &self.model_matrix_bind_group,
                        model_index,
                        pos_buf,
                        gm.vertex_count,
                        resolve,
                    );
                }
            }
        }

        let (w, h, swapchain_format, camera_layout) = {
            let vp = self.viewport_ref(viewport_id)?;
            (
                vp.canvas_width(),
                vp.canvas_height(),
                vp.swapchain_format().cloned(),
                vp.camera_layout().clone(),
            )
        };
        let camera_bg = self.viewport_ref(viewport_id)?.camera_bind_group()?.clone();

        if self.selected_handle.is_some() {
            let _ = self.render_jfa_outline(
                w,
                h,
                swapchain_format.as_ref(),
                &camera_bg,
                &camera_layout,
                &swap_view,
                draw_items,
            );
        }

        if let Some(pass) = &self.debug_overlay {
            if !self.debug_draw_list.is_empty() {
                let _ = pass.render(&self.device, &self.queue, &swap_view, &self.debug_draw_list);
            }
        }

        Ok(())
    }

    fn ensure_pipeline(&mut self, viewport_id: u32, mode: ShadingMode) -> Result<(), JsValue> {
        let viewport = self.viewport_ref(viewport_id)?;

        let swapchain_format = viewport.swapchain_format();

        if self.render_pipelines.contains_key(&mode) {
            return Ok(());
        }
        let format = swapchain_format
            .ok_or_else(|| JsValue::from_str("set_canvas_context not called yet"))?;

        let pipeline = self.compile_render_pipeline(viewport, mode, *format)?;
        self.render_pipelines.insert(mode, pipeline);

        Ok(())
    }

    fn compile_render_pipeline(
        &self,
        viewport: &viewport::ViewportState,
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

        let camera_layout = viewport.camera_layout();
        let matcap_layout = self.shading.matcap_layout();

        let bgls = Array::new();
        bgls.push(camera_layout);
        bgls.push(&self.model_matrix_layout);
        if mode_needs_group1(mode) {
            bgls.push(
                matcap_layout
                    .ok_or_else(|| JsValue::from_str("upload_matcap() required for matcap mode"))?,
            );
        }
        let pl = self
            .device
            .create_pipeline_layout(&GpuPipelineLayoutDescriptor::new(&bgls));

        let desc = GpuRenderPipelineDescriptor::new(&pl, &vs);
        let ms = GpuMultisampleState::new();
        ms.set_count(viewport.sample_count());
        desc.set_multisample(&ms);
        desc.set_fragment(&fs);
        desc.set_primitive(&GpuPrimitiveState::new());
        desc.set_depth_stencil(&depth);
        desc.set_label(&format!("render_pipeline_{:?}", mode));
        self.device.create_render_pipeline(&desc)
    }

    pub fn mesh_indices_for_object(&self, object_handle: ObjectHandle) -> Vec<usize> {
        self.geometry.mesh_indices_for_object(object_handle)
    }

    pub fn set_mesh_to_object(&mut self, mesh_handle: MeshHandle, object_handle: ObjectHandle) {
        self.geometry.set_mesh_to_object(mesh_handle, object_handle);
    }

    pub fn rebuild_overlay(
        &mut self,
        camera_layout: &GpuBindGroupLayout,
        sample_count: u32,
        swapchain_format: &GpuTextureFormat,
        mesh_handle: u32,
        mesh: &mut Mesh,
    ) {
        self.overlay.rebuild_overlay(
            &self.device,
            &self.queue,
            camera_layout,
            &self.model_matrix_layout,
            sample_count,
            Some(swapchain_format),
            mesh_handle,
            mesh,
        );
    }

    pub fn set_overlay_mode(&mut self, object_handle: ObjectHandle, mode: u8) {
        self.object_overlay_modes.insert(object_handle, mode);
        let mesh_indices = self.geometry.mesh_indices_for_object(object_handle);

        for idx in mesh_indices {
            self.overlay.set_overlay_mode(&self.queue, idx as u32, mode);
        }
    }

    pub fn get_overlay_mode(&self, object_handle: ObjectHandle) -> u8 {
        self.object_overlay_modes
            .get(&object_handle)
            .copied()
            .unwrap_or(OverlayMode::Face as u8)
    }

    pub fn get_overlay_selection(&self, mesh_handle: u32) -> Vec<u32> {
        self.overlay.get_overlay_selection(mesh_handle)
    }

    pub fn remove_overlay(&mut self, object_handle: ObjectHandle) {
        let mesh_indices = self.geometry.mesh_indices_for_object(object_handle);

        for idx in mesh_indices {
            self.overlay.remove_overlay(idx as u32);
        }
    }

    pub fn dispatch_object_pick(
        &mut self,
        viewport_id: u32,
        camera_bind_group: &GpuBindGroup,
        camera_layout: GpuBindGroupLayout,
        canvas_width: u32,
        canvas_height: u32,
        pixel_x: u32,
        pixel_y: u32,
        draw_items: &[(ObjectHandle, MeshHandle, [f32; 16])],
    ) -> Result<(), JsValue> {
        let geometry_layout = self.geometry.geometry_layout_ro().clone();
        let gpu_meshes = self.geometry.meshes();

        self.overlay.dispatch_object_pick(
            &self.device,
            &self.queue,
            viewport_id,
            &camera_bind_group,
            &camera_layout,
            &geometry_layout,
            &self.model_matrix_buffer,
            &self.model_matrix_bind_group,
            &self.model_matrix_layout,
            canvas_width,
            canvas_height,
            gpu_meshes,
            draw_items,
            pixel_x,
            pixel_y,
        )?;

        if let Some(pick_tex) = self.overlay.object_pick_texture(viewport_id) {
            self.tex_inspector.register(
                "object_pick_texture",
                pick_tex,
                canvas_width,
                canvas_height,
                GpuTextureFormat::R32uint,
            );
        }

        Ok(())
    }

    pub fn map_object_pick_readback(&self, viewport_id: u32) -> Result<Promise, JsValue> {
        self.overlay.map_object_pick_readback(viewport_id)
    }

    pub fn finish_object_pick(&mut self, viewport_id: u32, additive: bool) -> Option<ObjectHandle> {
        self.overlay
            .finish_object_pick(viewport_id)
            .map(ObjectHandle)
    }

    pub fn dispatch_pick_overlay(
        &mut self,
        viewport_id: u32,
        camera_bind_group: GpuBindGroup,
        camera_layout: GpuBindGroupLayout,
        sample_count: u32,
        swapchain_format: GpuTextureFormat,
        canvas_width: u32,
        canvas_height: u32,
        mesh_handle: u32,
        pixel_x: u32,
        pixel_y: u32,
    ) -> Result<(), JsValue> {
        let gpu_meshes = self.geometry.meshes();

        self.overlay.dispatch_pick_overlay(
            &self.device,
            &self.queue,
            viewport_id,
            mesh_handle,
            pixel_x,
            pixel_y,
            &camera_bind_group,
            &camera_layout,
            &self.model_matrix_bind_group,
            &self.model_matrix_layout,
            sample_count,
            Some(&swapchain_format),
            canvas_width,
            canvas_height,
            gpu_meshes,
        )
    }

    /// Returns a JS Promise that resolves once the readback buffer is mapped.
    /// Await this before calling `finish_pick_overlay`.
    pub fn map_pick_readback(&self, viewport_id: u32) -> Result<Promise, JsValue> {
        self.overlay.map_pick_readback(viewport_id)
    }

    /// Call after the Promise resolves. Reads hit ID, updates selection buffer.
    /// Returns `Some((element_id, mode))` on hit, `None` on miss.
    pub fn finish_pick_overlay(
        &mut self,
        mesh_handle: u32,
        viewport_id: u32,
        additive: bool,
    ) -> Option<(u32, OverlayMode)> {
        self.overlay
            .finish_pick_overlay(&self.queue, mesh_handle, viewport_id, additive)
    }

    pub fn dispatch_box_pick(
        &mut self,
        viewport_id: u32,
        camera_bind_group: GpuBindGroup,
        camera_layout: GpuBindGroupLayout,
        sample_count: u32,
        swapchain_format: GpuTextureFormat,
        canvas_width: u32,
        canvas_height: u32,
        mesh_handle: u32,
        x0: u32,
        y0: u32,
        x1: u32,
        y1: u32,
    ) -> Result<(GpuBuffer, u32, u32), JsValue> {
        let gpu_meshes = self.geometry.meshes();

        let out = self.overlay.dispatch_box_pick(
            &self.device,
            &self.queue,
            viewport_id,
            mesh_handle,
            x0,
            y0,
            x1,
            y1,
            &camera_bind_group,
            &camera_layout,
            &self.model_matrix_bind_group,
            &self.model_matrix_layout,
            sample_count,
            Some(&swapchain_format),
            canvas_width,
            canvas_height,
            &gpu_meshes,
        )?;

        if let Some(pick_tex) = self.overlay.pick_texture(viewport_id) {
            self.tex_inspector.register(
                "pick_texture",
                pick_tex,
                canvas_width,
                canvas_height,
                GpuTextureFormat::R32uint,
            );
        }

        Ok(out)
    }

    pub fn finish_box_pick(
        &mut self,
        mesh_handle: u32,
        readback_buf: &GpuBuffer,
        rect_w: u32,
        rect_h: u32,
        additive: bool,
    ) -> Vec<u32> {
        self.overlay.finish_box_pick(
            &self.queue,
            mesh_handle,
            readback_buf,
            rect_w,
            rect_h,
            additive,
        )
    }

    pub fn apply_overlay_selection(
        &mut self,
        mesh_handle: usize,
        mode: OverlayMode,
        indices: &[u32],
    ) {
        self.overlay
            .apply_overlay_selection(&self.queue, mesh_handle, mode, indices);
    }

    pub fn upload_cpu_mesh(&mut self, mesh_handle: MeshHandle, mesh: &Mesh) -> Result<(), JsValue> {
        self.geometry
            .upload_cpu_mesh(&self.device, &self.queue, mesh_handle, mesh)
    }

    fn render_jfa_outline(
        &mut self,
        w: u32,
        h: u32,
        swapchain_format: Option<&GpuTextureFormat>,
        camera_bind_group: &GpuBindGroup,
        camera_layout: &GpuBindGroupLayout,
        swap_view: &GpuTextureView,
        draw_items: &[(ObjectHandle, MeshHandle, [f32; 16])],
    ) -> Result<(), JsValue> {
        let selected_object = match self.selected_handle {
            Some(h) => h,
            None => return Ok(()),
        };

        let mesh_indices = self.geometry.mesh_indices_for_object(selected_object);
        if mesh_indices.is_empty() {
            return Ok(());
        }

        let model_index = self
            .selected_handle
            .and_then(|sel| draw_items.iter().position(|(oh, _, _)| *oh == sel))
            .map(|i| i as u32)
            .unwrap_or(0);

        self.outline.render_jfa_outline(
            &self.device,
            &self.queue,
            swap_view,
            w,
            h,
            swapchain_format,
            camera_bind_group,
            camera_layout,
            &self.model_matrix_bind_group,
            model_index,
            &self.model_matrix_layout,
            &mesh_indices,
            self.geometry.meshes(),
        )
    }

    pub fn set_outline_params(
        &mut self,
        outline_px: f32,
        r: f32,
        g: f32,
        b: f32,
        a: f32,
    ) -> Result<(), JsValue> {
        self.outline.set_outline_params(outline_px, r, g, b, a)
    }

    pub fn dispatch_geometry(&self, opcode: OpCode, params: &[u8], handle: MeshHandle) {
        self.geometry
            .dispatch_geometry(&self.device, &self.queue, opcode, params, handle);
    }

    pub fn upload_matcap(&mut self, rgba: &[u8], width: u32, height: u32) -> Result<(), JsValue> {
        self.shading.upload_matcap(
            &self.device,
            &self.queue,
            &mut self.render_pipelines,
            rgba,
            width,
            height,
        )
    }

    pub fn ensure_debug_overlay(&mut self, format: GpuTextureFormat) -> Result<(), JsValue> {
        if self.debug_overlay.is_none() {
            self.debug_overlay = Some(Overlay2dPass::new(&self.device, format)?);
        }
        Ok(())
    }

    pub(crate) fn debug_list_textures(&self) -> String {
        serde_json::to_string(&self.tex_inspector.list_names()).unwrap_or_default()
    }

    pub fn debug_capture_texture(&self, name: &str) -> Result<Promise, JsValue> {
        use wasm_bindgen_futures::{JsFuture, future_to_promise};

        let pending = self
            .tex_inspector
            .begin_capture(name, &self.device, &self.queue)
            .map_err(|e| {
                JsValue::from_str(&format!(
                    "debug_capture_texture: begin_capture failed: {:?}",
                    e
                ))
            })?;

        let promise = future_to_promise(async move {
            JsFuture::from(pending.promise.clone()).await?;

            let rgba = TexInspector::finish_capture(&pending).map_err(|e| {
                JsValue::from_str(&format!(
                    "debug_capture_texture: finish_capture failed: {:?}",
                    e
                ))
            })?;

            let meta = serde_json::json!({
                "width": pending.width,
                "height": pending.height,
            });

            let meta_bytes = serde_json::to_vec(&meta)
                .map_err(|e| JsValue::from_str(&format!("serialize meta failed: {e}")))?;

            let mut out = Vec::with_capacity(4 + meta_bytes.len() + rgba.len());
            out.extend_from_slice(&(meta_bytes.len() as u32).to_le_bytes());
            out.extend_from_slice(&meta_bytes);
            out.extend_from_slice(&rgba);

            Ok(JsValue::from(Uint8Array::from(out.as_slice())))
        });

        Ok(promise)
    }
}
