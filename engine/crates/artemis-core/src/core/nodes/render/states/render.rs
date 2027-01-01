use crate::core::debugging::error::DebugError;
use crate::core::debugging::overlay2d::{DrawList, Overlay2dPass};
use crate::core::debugging::tex_inspector::TexInspector;
use crate::core::nodes::render::error::RenderError;
use crate::core::nodes::render::states::scene::error::SceneError;
use crate::core::nodes::render::states::shading::materialx::state::DebugTarget;
use crate::core::nodes::render::states::utils::{make_vertex_buffer_layouts, pack_camera_uniform};
use crate::core::nodes::render::states::viewport::error::ViewportError;
use crate::core::nodes::render::states::viewport::state::ViewportState;
use crate::core::nodes::render::states::{geometry, indirect, overlay, scene, shading};
use crate::core::nodes::types::OpCode;
use crate::core::picking::mesh_elements::render::render_overlay;
use crate::core::picking::mesh_elements::state::{OverlayCpuData, OverlayMode};
use crate::core::resources::scene_object::SceneSnapshot;
use crate::core::runtime::frame::MeshUpload;
use crate::core::shading::shading::ShadingMode;
use crate::core::shading::wgsl::assemble_shader;
use crate::core::util::js::js_error_message;
use artemis_plugin_api::{MeshHandle, ObjectHandle};
use glam::Mat4;
use js_sys::{Promise, Uint8Array};
use std::collections::HashMap;
use std::pin::Pin;
use wasm_bindgen::sys::Undefined;
use wasm_bindgen_futures::JsFuture;
use web_sys::{
    GpuBindGroup, GpuBindGroupLayout, GpuBuffer, GpuCanvasContext, GpuColorTargetState,
    GpuCommandEncoderDescriptor, GpuCompareFunction, GpuDepthStencilState, GpuDevice,
    GpuFragmentState, GpuIndexFormat, GpuLoadOp, GpuMultisampleState, GpuPipelineLayoutDescriptor,
    GpuPrimitiveState, GpuQueue, GpuRenderPassColorAttachment, GpuRenderPassDepthStencilAttachment,
    GpuRenderPassDescriptor, GpuRenderPipeline, GpuRenderPipelineDescriptor,
    GpuShaderModuleDescriptor, GpuStoreOp, GpuTextureFormat, GpuTextureView, GpuVertexState,
};

pub struct RenderState {
    device: GpuDevice,
    queue: GpuQueue,

    geometry: geometry::state::GeometryState,
    shading: shading::state::ShadingState,
    overlay: overlay::state::OverlayState,
    viewports: HashMap<u32, ViewportState>,
    scene: scene::state::SceneState,
    indirect: indirect::IndirectState,

    scene_revision: Option<u64>,
    pending_uploads: HashMap<MeshHandle, MeshUpload>,

    render_pipelines: HashMap<ShadingMode, GpuRenderPipeline>,

    selected_handle: Option<ObjectHandle>,

    outline_px: f32,
    outline_color: [f32; 4],

    object_overlay_modes: HashMap<ObjectHandle, u8>,
    edit_mode: bool,

    debug_overlay: Option<Overlay2dPass>,
    pub debug_draw_list: DrawList,
    pub tex_inspector: TexInspector,
}

impl RenderState {
    pub fn new(device: GpuDevice, queue: GpuQueue) -> Result<Self, RenderError> {
        Ok(Self {
            geometry: geometry::state::GeometryState::new(&device)?,
            overlay: overlay::state::OverlayState::new(),
            shading: shading::state::ShadingState::new(),
            viewports: HashMap::new(),
            scene: scene::state::SceneState::new(&device, 65535, 65535)?,

            indirect: indirect::IndirectState::new(&device, 4096).map_err(|e| {
                RenderError::GpuOperation(format!(
                    "failed to initialize indirect GPU state: {}",
                    js_error_message(e),
                ))
            })?,
            scene_revision: None,
            pending_uploads: HashMap::new(),
            device,
            queue,
            render_pipelines: HashMap::new(),
            selected_handle: None,
            outline_color: [0.4, 0.631, 1.0, 1.0],
            outline_px: 0.0,
            object_overlay_modes: HashMap::new(),
            edit_mode: false,
            debug_overlay: None,
            debug_draw_list: DrawList::new(),
            tex_inspector: TexInspector::new(),
        })
    }

    fn ensure_viewport(&mut self, viewport_id: u32) -> Result<(), ViewportError> {
        if self.viewports.contains_key(&viewport_id) {
            return Ok(());
        }

        let viewport = ViewportState::new(&self.device)?;
        self.viewports.insert(viewport_id, viewport);
        Ok(())
    }

    pub fn viewport_mut(&mut self, viewport_id: u32) -> Result<&mut ViewportState, ViewportError> {
        self.viewports
            .get_mut(&viewport_id)
            .ok_or(ViewportError::NotFound(viewport_id))
    }

    pub fn viewport_ref(&self, viewport_id: u32) -> Result<&ViewportState, ViewportError> {
        self.viewports
            .get(&viewport_id)
            .ok_or(ViewportError::NotFound(viewport_id))
    }

    pub fn set_mesh_buffers(
        &mut self,
        handle: MeshHandle,
        pos: GpuBuffer,
        norm: GpuBuffer,
        uv: GpuBuffer,
        tangent: GpuBuffer,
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
            tangent,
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
    ) -> Result<(), RenderError> {
        self.ensure_viewport(viewport_id)?;

        let device = self.device.clone();

        let active_mode = self.shading.active_mode();
        let should_ensure_pipeline =
            matches!(active_mode, ShadingMode::Matcap) && self.shading.matcap_layout().is_ok();

        {
            let viewport = self.viewport_mut(viewport_id)?;
            viewport.set_canvas_context(&device, ctx, format, width, height)?;
        }

        if should_ensure_pipeline {
            self.ensure_pipeline(viewport_id, ShadingMode::Matcap)?;
        }

        self.ensure_debug_overlay(format)?;

        Ok(())
    }

    pub fn set_grid_visible(&mut self, viewport_id: u32, visible: bool) -> Result<(), RenderError> {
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

    pub fn set_grid_scale(&mut self, viewport_id: u32, scale: f32) -> Result<(), RenderError> {
        self.ensure_viewport(viewport_id)?;
        self.viewport_mut(viewport_id)?.set_grid_scale(scale);
        Ok(())
    }

    pub fn on_canvas_resize(
        &mut self,
        viewport_id: u32,
        width: u32,
        height: u32,
    ) -> Result<(), RenderError> {
        self.ensure_viewport(viewport_id)?;

        let device = self.device.clone();

        self.viewport_mut(viewport_id)?
            .on_canvas_resize(&device, width, height)?;

        Ok(())
    }

    /// Switch shading mode at runtime. Compiles the pipeline on first use.
    pub fn set_shading_mode(&mut self, mode: ShadingMode) {
        self.shading.set_shading_mode(mode);
    }

    pub fn set_edit_mode(&mut self, active: bool) {
        self.edit_mode = active;
    }

    pub fn scene_is_current(&self, revision: u64) -> bool {
        self.scene_revision == Some(revision)
    }

    /// Index count the uploaded snapshot holds for `mesh` (only displayed meshes have one).
    pub fn scene_index_count(&self, mesh: MeshHandle) -> Option<u32> {
        self.scene.batch_index_count(mesh.0)
    }

    pub fn sync_scene(&mut self, scene: SceneSnapshot, revision: u64) -> Result<(), RenderError> {
        self.indirect.upload_batches(&self.queue, &scene.batches);
        self.scene.upload_snapshot(&self.queue, scene)?;
        self.scene_revision = Some(revision);

        Ok(())
    }

    pub fn render_frame(
        &mut self,
        viewport_id: u32,
        proj: &[f32; 16],
        view: &[f32; 16],
    ) -> Result<(), RenderError> {
        self.ensure_viewport(viewport_id)?;

        let active_mode = self.shading.active_mode();

        if matches!(active_mode, ShadingMode::Matcap) {
            self.ensure_pipeline(viewport_id, ShadingMode::Matcap)?;
        }

        let (
            canvas_ctx,
            camera_bg,
            camera_buffer,
            canvas_width,
            canvas_height,
            sample_count,
            camera_layout,
            swapchain_format,
        ) = {
            let viewport = self.viewport_ref(viewport_id)?;

            (
                viewport.canvas_context()?.clone(),
                viewport.camera_bind_group()?.clone(),
                viewport.camera_buffer().clone(),
                viewport.canvas_width(),
                viewport.canvas_height(),
                viewport.sample_count(),
                viewport.camera_layout().clone(),
                viewport.swapchain_format()?.clone(),
            )
        };

        let cam = pack_camera_uniform(
            Mat4::from_cols_array(view),
            Mat4::from_cols_array(proj),
            canvas_width as f32,
            canvas_height as f32,
        );

        self.queue
            .write_buffer_with_f64_and_u8_array(
                &camera_buffer,
                0.0,
                &Uint8Array::from(cam.as_slice()),
            )
            .map_err(|error| RenderError::GpuOperation(js_error_message(error)))?;

        let swap_tex = canvas_ctx
            .get_current_texture()
            .map_err(|error| RenderError::GpuOperation(js_error_message(error)))?;
        let swap_view = swap_tex
            .create_view()
            .map_err(|error| RenderError::GpuOperation(js_error_message(error)))?;

        let encoder = self
            .device
            .create_command_encoder_with_descriptor(&GpuCommandEncoderDescriptor::new());

        let world = Mat4::from_cols_array(view).inverse();
        let grid_rays = Mat4::from_cols(
            world.x_axis / proj[0],
            world.y_axis / proj[5],
            -world.z_axis,
            world.w_axis,
        )
        .to_cols_array();

        {
            let viewport = self.viewport_ref(viewport_id)?;
            viewport.write_uniform(&self.queue, &grid_rays)?;
        }

        let grid_target = if sample_count > 1 {
            self.viewport_ref(viewport_id)?
                .msaa_color_view()
                .ok_or(ViewportError::MsaaColorViewUnavailable)?
                .clone()
        } else {
            swap_view.clone()
        };

        let grid_att = GpuRenderPassColorAttachment::new_with_gpu_texture_view(
            GpuLoadOp::Clear,
            GpuStoreOp::Store,
            &grid_target,
        );
        let clear_value = [
            js_sys::Number::from(0.0),
            js_sys::Number::from(0.0),
            js_sys::Number::from(0.0),
            js_sys::Number::from(1.0),
        ];

        grid_att.set_clear_value(&clear_value);

        let grid_atts: [js_sys::JsOption<GpuRenderPassColorAttachment>; 1] =
            [js_sys::JsOption::<GpuRenderPassColorAttachment>::wrap(
                grid_att,
            )];

        let grid_pass = encoder
            .begin_render_pass(&GpuRenderPassDescriptor::new(&grid_atts))
            .map_err(|error| RenderError::GpuOperation(js_error_message(error)))?;

        {
            let viewport = self.viewport_ref(viewport_id)?;
            grid_pass.set_pipeline(viewport.grid_pipeline()?);
            grid_pass.set_bind_group(0, Some(viewport.grid_bind_group()));
        }

        grid_pass.draw(3u32);
        grid_pass.end();

        let color_target = if sample_count > 1 {
            self.viewport_ref(viewport_id)?
                .msaa_color_view()
                .ok_or(ViewportError::MsaaColorViewUnavailable)?
                .clone()
        } else {
            swap_view.clone()
        };

        let color_att = GpuRenderPassColorAttachment::new_with_gpu_texture_view(
            GpuLoadOp::Load,
            GpuStoreOp::Store,
            &color_target,
        );

        if sample_count > 1 {
            color_att.set_resolve_target_gpu_texture_view(&swap_view);
        }

        let color_attrs: [js_sys::JsOption<GpuRenderPassColorAttachment>; 1] =
            [js_sys::JsOption::<GpuRenderPassColorAttachment>::wrap(
                color_att,
            )];

        let depth_view = if sample_count > 1 {
            self.viewport_ref(viewport_id)?
                .msaa_depth_view()
                .ok_or(ViewportError::MsaaDepthViewUnavailable)?
                .clone()
        } else {
            self.viewport_ref(viewport_id)?
                .depth_view()
                .ok_or(ViewportError::DepthViewUnavailable)?
                .clone()
        };

        let depth_att = GpuRenderPassDepthStencilAttachment::new_with_gpu_texture_view(&depth_view);
        depth_att.set_depth_load_op(GpuLoadOp::Clear);
        depth_att.set_depth_store_op(GpuStoreOp::Store);
        depth_att.set_depth_clear_value(1.0);

        let Some(scene) = self.scene.snapshot() else {
            return Ok(());
        };

        let pass_desc = GpuRenderPassDescriptor::new(&color_attrs);
        pass_desc.set_depth_stencil_attachment(&depth_att);

        let pass = encoder
            .begin_render_pass(&pass_desc)
            .map_err(|error| RenderError::GpuOperation(js_error_message(error)))?;

        match active_mode {
            ShadingMode::Matcap => {
                let pipeline = self
                    .render_pipelines
                    .get(&ShadingMode::Matcap)
                    .ok_or(RenderError::Pipeline("Matcap pipeline not ready".into()))?;

                pass.set_pipeline(pipeline);
                pass.set_bind_group(0, Some(&camera_bg));
                pass.set_bind_group(1, Some(&self.scene.object_bg));
                pass.set_bind_group(2, Some(&self.scene.transform_bg));

                let matcap_bg = self.shading.matcap_bind_group()?;

                pass.set_bind_group(3, Some(matcap_bg));

                for (batch_idx, batch) in scene.batches.iter().enumerate() {
                    let Some(gm) = self.geometry.mesh(MeshHandle(batch.mesh_id)) else {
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

                        pass.draw_indexed_indirect_with_f64(
                            &self.indirect.args_buf,
                            (size_of::<indirect::IndirectDrawIndexedArgs>() * batch_idx) as f64,
                        );
                    }
                }
            }

            ShadingMode::Material => {
                for batch in &scene.batches {
                    let Some(gm) = self.geometry.mesh(MeshHandle(batch.mesh_id)) else {
                        continue;
                    };

                    let (Some(pos), Some(norm), Some(tangent)) =
                        (&gm.position_buffer, &gm.normal_buffer, &gm.tangent_buffer)
                    else {
                        continue;
                    };

                    let start = batch.first_instance as usize;
                    let end = start
                        .checked_add(batch.instance_count as usize)
                        .filter(|&end| end <= scene.objects.len())
                        .ok_or(RenderError::InvalidSceneBatchRange {
                            first_instance: batch.first_instance,
                            instance_count: batch.instance_count,
                            object_count: scene.objects.len(),
                        })?;

                    let objects = &scene.objects[start..end];
                    let mut run_start = 0usize;

                    while run_start < objects.len() {
                        let material_id = objects[run_start].material_index;
                        let mut run_end = run_start + 1;

                        while run_end < objects.len()
                            && objects[run_end].material_index == material_id
                        {
                            run_end += 1;
                        }

                        let run_count = (run_end - run_start) as u32;
                        let first_instance = batch.first_instance + run_start as u32;

                        let pipeline = self.shading.materialx.pipeline_for(
                            &self.device,
                            viewport_id,
                            swapchain_format,
                            sample_count,
                            material_id,
                            &camera_layout,
                            &self.scene.object_layout,
                            &self.scene.transform_layout,
                        )?;

                        pass.set_pipeline(&pipeline);

                        self.shading.materialx.bind_material(&pass, material_id)?;

                        pass.set_bind_group(1, Some(&camera_bg));
                        pass.set_bind_group(2, Some(&self.scene.object_bg));
                        pass.set_bind_group(3, Some(&self.scene.transform_bg));

                        pass.set_vertex_buffer(0, Some(pos));
                        pass.set_vertex_buffer(1, Some(norm));
                        pass.set_vertex_buffer(2, Some(tangent));

                        let Some(idx_buf) = &gm.index_buffer else {
                            run_start = run_end;
                            continue;
                        };

                        pass.set_index_buffer_with_f64_and_f64(
                            idx_buf,
                            GpuIndexFormat::Uint32,
                            0.0,
                            (gm.index_count * 4) as f64,
                        );

                        pass.draw_indexed_with_instance_count_and_first_index_and_base_vertex_and_first_instance(
                            gm.index_count,
                            run_count,
                            0,
                            0,
                            first_instance,
                        );

                        run_start = run_end;
                    }
                }
            }
        }

        pass.end();

        let command_buffers = encoder.finish();
        self.queue.submit(&[command_buffers]);

        if self.edit_mode {
            if let Some(pipelines) = self.overlay.overlay_pipelines() {
                let overlay_color_view = if sample_count > 1 {
                    self.viewport_ref(viewport_id)?
                        .msaa_color_view()
                        .ok_or(ViewportError::MsaaColorViewUnavailable)?
                        .clone()
                } else {
                    swap_view.clone()
                };

                let overlay_depth_view = if sample_count > 1 {
                    self.viewport_ref(viewport_id)?
                        .msaa_depth_view()
                        .ok_or(ViewportError::MsaaDepthViewUnavailable)?
                        .clone()
                } else {
                    self.viewport_ref(viewport_id)?
                        .depth_view()
                        .ok_or(ViewportError::DepthViewUnavailable)?
                        .clone()
                };

                let resolve_view = if sample_count > 1 {
                    Some(swap_view.clone())
                } else {
                    None
                };

                let Some(selected_object) = self.selected_handle else {
                    return Ok(());
                };

                let Some(object_index) = self.scene.object_index_for_object_id(selected_object.0)
                else {
                    return Ok(());
                };

                let Some(scene) = self.scene.snapshot() else {
                    return Ok(());
                };

                let Some(scene_object) = scene.objects.get(object_index as usize) else {
                    return Ok(());
                };

                let mesh_handle = MeshHandle(scene_object.mesh_id);

                let Some(handle) = self.overlay.overlay_handle(mesh_handle.0 as usize) else {
                    return Ok(());
                };

                let Some(gm) = self.geometry.mesh(mesh_handle) else {
                    return Ok(());
                };

                let Some(pos_buf) = gm.position_buffer.as_ref() else {
                    return Ok(());
                };

                let Some(object_index) = self.scene.object_index_for_object_id(selected_object.0)
                else {
                    return Ok(());
                };

                render_overlay(
                    handle,
                    pipelines,
                    &self.queue,
                    &self.device,
                    &overlay_color_view,
                    &overlay_depth_view,
                    &camera_bg,
                    &self.scene.transform_bg,
                    object_index,
                    pos_buf,
                    gm.vertex_count,
                    resolve_view.as_ref(),
                )?;
            }
        }

        if self.selected_handle.is_some() {
            let _ = self.render_outline(viewport_id, &swap_view);
        }

        if let Some(pass) = &self.debug_overlay {
            if !self.debug_draw_list.is_empty() {
                pass.render(&self.device, &self.queue, &swap_view, &self.debug_draw_list)?;
            }
        }

        Ok(())
    }

    fn ensure_pipeline(&mut self, viewport_id: u32, mode: ShadingMode) -> Result<(), RenderError> {
        if !matches!(mode, ShadingMode::Matcap) {
            return Ok(());
        }

        let viewport = self.viewport_ref(viewport_id)?;

        if self.render_pipelines.contains_key(&ShadingMode::Matcap) {
            return Ok(());
        }

        let format = viewport.swapchain_format()?;

        let pipeline = self.compile_render_pipeline(viewport, ShadingMode::Matcap, *format)?;

        self.render_pipelines.insert(ShadingMode::Matcap, pipeline);

        Ok(())
    }

    fn compile_render_pipeline(
        &self,
        viewport: &ViewportState,
        mode: ShadingMode,
        format: GpuTextureFormat,
    ) -> Result<GpuRenderPipeline, RenderError> {
        if !matches!(mode, ShadingMode::Matcap) {
            return Err(RenderError::Pipeline(
                "render pipeline is only for built-in shading modes".into(),
            ));
        }

        let shader_source = assemble_shader(ShadingMode::Matcap);

        let sm_desc = GpuShaderModuleDescriptor::new(&shader_source);
        sm_desc.set_label("shader_Matcap");

        let module = self.device.create_shader_module(&sm_desc);

        let vs = GpuVertexState::new(&module);
        vs.set_entry_point("vs");
        vs.set_buffers(&make_vertex_buffer_layouts());

        let targets: [js_sys::JsOption<GpuColorTargetState>; 1] =
            [js_sys::JsOption::<GpuColorTargetState>::wrap(
                GpuColorTargetState::new(format),
            )];
        let fs = GpuFragmentState::new(&module, &targets);
        fs.set_entry_point("fs");

        let depth = GpuDepthStencilState::new(GpuTextureFormat::Depth24plus);
        depth.set_depth_write_enabled(true);
        depth.set_depth_compare(GpuCompareFunction::Less);

        let camera_layout = viewport.camera_layout();
        let object_layout = &self.scene.object_layout;
        let transform_layout = &self.scene.transform_layout;
        let matcap_layout = self.shading.matcap_layout()?;

        // Matcap ABI:
        // group 0 = camera
        // group 1 = objects
        // group 2 = transforms
        // group 3 = matcap
        let bgls: [js_sys::JsOption<GpuBindGroupLayout>; 4] = [
            js_sys::JsOption::wrap((*camera_layout).clone()),
            js_sys::JsOption::wrap((*object_layout).clone()),
            js_sys::JsOption::wrap((*transform_layout).clone()),
            js_sys::JsOption::wrap((*matcap_layout).clone()),
        ];

        let pipeline_layout = self
            .device
            .create_pipeline_layout(&GpuPipelineLayoutDescriptor::new(&bgls));

        let descriptor = GpuRenderPipelineDescriptor::new(&pipeline_layout, &vs);
        let multisample = GpuMultisampleState::new();
        multisample.set_count(viewport.sample_count());
        descriptor.set_multisample(&multisample);
        descriptor.set_fragment(&fs);
        descriptor.set_primitive(&GpuPrimitiveState::new());
        descriptor.set_depth_stencil(&depth);
        descriptor.set_label("render_pipeline_Matcap");

        Ok(self
            .device
            .create_render_pipeline(&descriptor)
            .map_err(|error| RenderError::Pipeline(js_error_message(error)))?)
    }

    pub fn rebuild_overlay(
        &mut self,
        camera_layout: &GpuBindGroupLayout,
        sample_count: u32,
        swapchain_format: &GpuTextureFormat,
        mesh_handle: u32,
        cpu: OverlayCpuData,
    ) {
        self.overlay.rebuild_overlay(
            &self.device,
            &self.queue,
            camera_layout,
            &self.scene.transform_layout,
            sample_count,
            Some(swapchain_format),
            mesh_handle,
            cpu,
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
    ) -> Result<(), RenderError> {
        let Some(scene) = self.scene.snapshot() else {
            return Ok(());
        };
        let gpu_meshes = self.geometry.meshes();

        self.overlay.dispatch_object_pick(
            &self.device,
            &self.queue,
            viewport_id,
            &camera_bind_group,
            &camera_layout,
            &self.scene.object_bg,
            &self.scene.object_layout,
            &self.scene.transform_bg,
            &self.scene.transform_layout,
            canvas_width,
            canvas_height,
            gpu_meshes,
            &scene.batches,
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

    pub fn map_object_pick_readback(
        &self,
        viewport_id: u32,
    ) -> Result<Promise<Undefined>, RenderError> {
        let promise = self.overlay.map_object_pick_readback(viewport_id)?;

        Ok(promise)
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
        object_handle: ObjectHandle,
        pixel_x: u32,
        pixel_y: u32,
    ) -> Result<(), RenderError> {
        let Some(object_index) = self.scene.object_index_for_object_id(object_handle.0) else {
            return Ok(());
        };

        let Some(scene) = self.scene.snapshot() else {
            return Ok(());
        };

        let Some(scene_obj) = scene.objects.get(object_index as usize) else {
            return Ok(());
        };

        let mesh_id = scene_obj.mesh_id;
        let gpu_meshes = self.geometry.meshes();

        self.overlay.dispatch_pick_overlay(
            &self.device,
            &self.queue,
            viewport_id,
            mesh_id,
            object_index,
            pixel_x,
            pixel_y,
            &camera_bind_group,
            &camera_layout,
            &self.scene.transform_bg,
            &self.scene.transform_layout,
            sample_count,
            Some(&swapchain_format),
            canvas_width,
            canvas_height,
            gpu_meshes,
        )?;

        Ok(())
    }

    /// Returns a JS Promise that resolves once the readback buffer is mapped.
    /// Await this before calling `finish_pick_overlay`.
    pub fn map_pick_readback(&self, viewport_id: u32) -> Result<Promise<Undefined>, RenderError> {
        let promise = self.overlay.map_pick_readback(viewport_id)?;

        Ok(promise)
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
        object_handle: ObjectHandle,
        x0: u32,
        y0: u32,
        x1: u32,
        y1: u32,
    ) -> Result<(GpuBuffer, u32, u32), RenderError> {
        let object_index = self
            .scene
            .object_index_for_object_id(object_handle.0)
            .ok_or_else(|| SceneError::NotFound(format!("object id {}", object_handle.0)))?;

        let scene = self
            .scene
            .snapshot()
            .ok_or_else(|| SceneError::NotFound("snapshot".to_owned()))?;

        let scene_obj = scene
            .objects
            .get(object_index as usize)
            .ok_or_else(|| SceneError::NotFound(format!("object index {object_index}")))?;

        let mesh_id = scene_obj.mesh_id;
        let gpu_meshes = self.geometry.meshes();

        let out = self.overlay.dispatch_box_pick(
            &self.device,
            &self.queue,
            viewport_id,
            mesh_id,
            object_index,
            x0,
            y0,
            x1,
            y1,
            &camera_bind_group,
            &camera_layout,
            &self.scene.transform_bg,
            &self.scene.transform_layout,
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

    pub fn upload_mesh(&mut self, upload: &MeshUpload) -> Result<(), RenderError> {
        self.geometry
            .upload_mesh(&self.device, &self.queue, upload)?;

        Ok(())
    }

    pub fn take_pending_uploads(&mut self) -> HashMap<MeshHandle, MeshUpload> {
        std::mem::take(&mut self.pending_uploads)
    }

    pub fn defer_upload(&mut self, upload: MeshUpload) {
        self.pending_uploads.insert(upload.handle, upload);
    }

    fn render_outline(
        &mut self,
        viewport_id: u32,
        swap_view: &GpuTextureView,
    ) -> Result<(), RenderError> {
        let selected_object = match self.selected_handle {
            Some(handle) => handle,
            None => return Ok(()),
        };

        let Some(object_index) = self.scene.object_index_for_object_id(selected_object.0) else {
            return Ok(());
        };

        let Some(scene_snapshot) = self.scene.snapshot() else {
            return Ok(());
        };

        let Some(scene_object) = scene_snapshot.objects.get(object_index as usize) else {
            return Ok(());
        };

        let mesh_handle = MeshHandle(scene_object.mesh_id);

        let Some(gmesh) = self.geometry.mesh(mesh_handle) else {
            return Ok(());
        };

        if gmesh.position_buffer.is_none() {
            return Ok(());
        }

        let mesh_indices = [mesh_handle.0 as usize];

        // Split field borrows so the viewport can be mutably borrowed
        // while scene and geometry remain immutably accessible.
        let Self {
            device,
            queue,
            scene,
            geometry,
            viewports,
            outline_px,
            outline_color,
            ..
        } = self;

        let viewport = viewports
            .get_mut(&viewport_id)
            .ok_or(ViewportError::NotFound(viewport_id))?;

        viewport.render_outline(
            device,
            queue,
            viewport_id,
            swap_view,
            &scene.transform_bg,
            &scene.transform_layout,
            object_index,
            &mesh_indices,
            geometry.meshes(),
            *outline_px,
            *outline_color,
        )?;

        Ok(())
    }

    pub fn set_outline_params(
        &mut self,
        outline_px: f32,
        r: f32,
        g: f32,
        b: f32,
        a: f32,
    ) -> Result<(), RenderError> {
        self.outline_px = outline_px;
        self.outline_color = [r, g, b, a];
        Ok(())
    }

    pub fn dispatch_geometry(&self, opcode: OpCode, params: &[u8], handle: MeshHandle) {
        self.geometry
            .dispatch_geometry(&self.device, &self.queue, opcode, params, handle);
    }

    pub fn upload_matcap(
        &mut self,
        rgba: &[u8],
        width: u32,
        height: u32,
    ) -> Result<(), RenderError> {
        self.shading.upload_matcap(
            &self.device,
            &self.queue,
            &mut self.render_pipelines,
            rgba,
            width,
            height,
        )?;

        Ok(())
    }

    pub fn upload_material_shader(
        &mut self,
        material_id: u32,
        fragment_wgsl: &str,
        manifest_json: &str,
    ) -> Result<(), RenderError> {
        self.shading.materialx.upload_material_shader(
            &self.device,
            material_id,
            fragment_wgsl,
            manifest_json,
        )?;

        Ok(())
    }

    pub fn update_material_uniform_f32(
        &mut self,
        material_id: u32,
        name: &str,
        value: f32,
    ) -> Result<(), RenderError> {
        self.shading
            .materialx
            .update_uniform_f32(&self.queue, material_id, name, value)?;

        Ok(())
    }

    pub fn update_material_uniform_i32(
        &mut self,
        material_id: u32,
        name: &str,
        value: i32,
    ) -> Result<(), RenderError> {
        self.shading
            .materialx
            .update_uniform_i32(&self.queue, material_id, name, value)?;

        Ok(())
    }

    pub fn update_material_uniform_u32(
        &mut self,
        material_id: u32,
        name: &str,
        value: u32,
    ) -> Result<(), RenderError> {
        self.shading
            .materialx
            .update_uniform_u32(&self.queue, material_id, name, value)?;

        Ok(())
    }

    pub fn update_material_uniform_vec3(
        &mut self,
        material_id: u32,
        name: &str,
        value: [f32; 3],
    ) -> Result<(), RenderError> {
        self.shading
            .materialx
            .update_uniform_vec3(&self.queue, material_id, name, value)?;

        Ok(())
    }

    pub fn update_material_uniform_mat4(
        &mut self,
        material_id: u32,
        name: &str,
        value: [f32; 16],
    ) -> Result<(), RenderError> {
        self.shading
            .materialx
            .update_uniform_mat4(&self.queue, material_id, name, value)?;

        Ok(())
    }

    pub fn update_material_uniform_bytes(
        &mut self,
        material_id: u32,
        name: &str,
        bytes: &[u8],
    ) -> Result<(), RenderError> {
        self.shading
            .materialx
            .update_uniform_bytes(&self.queue, material_id, name, bytes)?;

        Ok(())
    }

    pub fn update_material_texture_rgba8(
        &mut self,
        material_id: u32,
        name: &str,
        rgba: &[u8],
        width: u32,
        height: u32,
    ) -> Result<(), RenderError> {
        self.shading.materialx.update_texture_rgba8(
            &self.device,
            &self.queue,
            material_id,
            name,
            rgba,
            width,
            height,
        )?;

        Ok(())
    }

    pub fn update_material_light_data(
        &mut self,
        material_id: u32,
        data: &[u8],
    ) -> Result<(), RenderError> {
        self.shading
            .materialx
            .update_light_data(&self.queue, material_id, data)?;

        Ok(())
    }

    pub fn update_material_light_count(
        &self,
        material_id: u32,
        count: i32,
    ) -> Result<(), RenderError> {
        self.shading
            .materialx
            .update_light_count(&self.queue, material_id, count)?;

        Ok(())
    }

    pub fn update_material_env_matrix(
        &self,
        material_id: u32,
        matrix: [f32; 16],
    ) -> Result<(), RenderError> {
        self.shading
            .materialx
            .update_env_matrix(&self.queue, material_id, matrix)?;

        Ok(())
    }

    pub fn update_material_env_intensity(
        &self,
        material_id: u32,
        value: f32,
    ) -> Result<(), RenderError> {
        self.shading
            .materialx
            .update_env_light_intensity(&self.queue, material_id, value)?;

        Ok(())
    }

    pub fn update_material_env_mips(
        &self,
        material_id: u32,
        value: i32,
    ) -> Result<(), RenderError> {
        self.shading
            .materialx
            .update_env_radiance_mips(&self.queue, material_id, value)?;

        Ok(())
    }

    pub fn update_material_env_samples(
        &self,
        material_id: u32,
        value: i32,
    ) -> Result<(), RenderError> {
        self.shading
            .materialx
            .update_env_radiance_samples(&self.queue, material_id, value)?;

        Ok(())
    }

    pub fn update_material_refraction_two_sided(
        &self,
        material_id: u32,
        value: u32,
    ) -> Result<(), RenderError> {
        self.shading
            .materialx
            .update_refraction_two_sided(&self.queue, material_id, value)?;

        Ok(())
    }

    pub fn update_material_view_position(
        &self,
        material_id: u32,
        position: [f32; 3],
    ) -> Result<(), RenderError> {
        self.shading
            .materialx
            .update_view_position(&self.queue, material_id, position)?;

        Ok(())
    }

    pub fn update_material_texture_rgba16f(
        &mut self,
        material_id: u32,
        name: &str,
        data: &[u8],
        width: u32,
        height: u32,
    ) -> Result<(), RenderError> {
        self.shading.materialx.update_texture_rgba16f(
            &self.device,
            &self.queue,
            material_id,
            name,
            data,
            width,
            height,
        )?;

        Ok(())
    }

    pub fn collect_material_debug_targets(
        &self,
        material_id: u32,
    ) -> Result<(GpuDevice, GpuQueue, Vec<DebugTarget>), RenderError> {
        let targets = self.shading.materialx.collect_debug_targets(material_id)?;
        Ok((self.device.clone(), self.queue.clone(), targets))
    }

    pub fn ensure_debug_overlay(&mut self, format: GpuTextureFormat) -> Result<(), RenderError> {
        if self.debug_overlay.is_none() {
            self.debug_overlay = Some(Overlay2dPass::new(&self.device, format)?);
        }
        Ok(())
    }

    pub(crate) fn debug_list_textures(&self) -> String {
        serde_json::to_string(&self.tex_inspector.list_names()).unwrap_or_default()
    }

    pub fn debug_capture_texture(
        &self,
        name: &str,
    ) -> Result<Pin<Box<dyn Future<Output = Result<Vec<u8>, RenderError>> + 'static>>, RenderError>
    {
        let pending = self
            .tex_inspector
            .begin_capture(name, &self.device, &self.queue)?;

        Ok(Box::pin(async move {
            JsFuture::from(pending.promise.clone())
                .await
                .map_err(DebugError::from)?;

            let rgba = TexInspector::finish_capture(&pending)?;

            let meta = serde_json::json!({
                "width": pending.width,
                "height": pending.height,
            });

            let meta_bytes = serde_json::to_vec(&meta)
                .map_err(|error| DebugError::MetadataSerialization(error.to_string()))?;

            let mut out = Vec::with_capacity(4 + meta_bytes.len() + rgba.len());

            out.extend_from_slice(&(meta_bytes.len() as u32).to_le_bytes());
            out.extend_from_slice(&meta_bytes);
            out.extend_from_slice(&rgba);

            Ok(out)
        }))
    }
}
