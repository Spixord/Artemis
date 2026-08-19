use crate::core::nodes::gpu::gmesh::GMesh;
use crate::core::picking::mesh_elements::pick_state::{GpuPickPipelines, GpuPickState};
use crate::core::picking::mesh_elements::render::{
    OverlayPipelines, ensure_gpu_buffers, make_topo_bind_group, write_selection,
};
use crate::core::picking::mesh_elements::state::{OverlayCpuData, OverlayHandle, OverlayMode};
use crate::core::picking::object::pick_state::{ObjectPickPipelines, ObjectPickState};
use crate::core::resources::mesh::Mesh;
use crate::core::resources::scene_object::MeshBatchRecord;
use js_sys::Promise;
use std::collections::HashMap;
use wasm_bindgen::JsValue;
use web_sys::{
    GpuBindGroup, GpuBindGroupLayout, GpuBuffer, GpuDevice, GpuQueue, GpuTexture, GpuTextureFormat,
};

pub(super) struct OverlayState {
    overlay_pipelines: Option<OverlayPipelines>,
    overlay_handles: Vec<Option<OverlayHandle>>,
    gpu_pick_pipelines: Option<GpuPickPipelines>,
    pick_states: HashMap<u32, GpuPickState>,
    active_overlay_handle: Option<usize>,

    object_pick_pipelines: Option<ObjectPickPipelines>,
    object_pick_states: HashMap<u32, ObjectPickState>,
}

impl OverlayState {
    pub(super) fn new() -> Self {
        Self {
            overlay_pipelines: None,
            overlay_handles: Vec::new(),
            gpu_pick_pipelines: None,
            pick_states: HashMap::new(),
            active_overlay_handle: None,
            object_pick_pipelines: None,
            object_pick_states: HashMap::new(),
        }
    }

    fn ensure_overlay_pipelines(
        &mut self,
        device: &GpuDevice,
        camera_layout: &GpuBindGroupLayout,
        transform_layout: &GpuBindGroupLayout,
        sample_count: u32,
        swapchain_format: Option<&GpuTextureFormat>,
    ) -> Result<(), JsValue> {
        if self.overlay_pipelines.is_some() {
            return Ok(());
        }
        let format =
            swapchain_format.ok_or_else(|| JsValue::from_str("set_canvas_context not called"))?;

        self.overlay_pipelines = Some(OverlayPipelines::new(
            device,
            camera_layout,
            transform_layout,
            *format,
            sample_count,
        )?);
        Ok(())
    }

    pub(super) fn rebuild_overlay(
        &mut self,
        device: &GpuDevice,
        queue: &GpuQueue,
        camera_layout: &GpuBindGroupLayout,
        transform_layout: &GpuBindGroupLayout,
        sample_count: u32,
        swapchain_format: Option<&GpuTextureFormat>,
        mesh_handle: u32,
        mesh: &mut Mesh,
    ) {
        mesh.ensure_indices();
        mesh.ensure_face_metadata();
        mesh.ensure_topology();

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

        let (prev_mode, prev_selected) = self
            .overlay_handles
            .get(idx)
            .and_then(|o| o.as_ref())
            .filter(|h| h.cpu.topology_version == topo_version)
            .map(|h| (h.mode, h.selected.clone()))
            .unwrap_or((OverlayMode::Face, Vec::new()));

        let mut new_handle = OverlayHandle::new(cpu);
        new_handle.mode = prev_mode;
        new_handle.selected = prev_selected;
        self.overlay_handles[idx] = Some(new_handle);

        let _ = self.ensure_overlay_pipelines(
            device,
            camera_layout,
            transform_layout,
            sample_count,
            swapchain_format,
        );
        if let Some(pipelines) = &self.overlay_pipelines {
            let sel_layout = &pipelines.selection_layout;
            if let Some(Some(h)) = self.overlay_handles.get_mut(idx) {
                ensure_gpu_buffers(h, device, queue, sel_layout);

                if !h.selected.is_empty() {
                    if let Some(sel_buf) = &h.gpu.selection_buf {
                        write_selection(&queue, sel_buf, h.gpu.element_count, &h.selected);
                    }
                }
            }
        }
    }

    pub(super) fn set_overlay_mode(&mut self, queue: &GpuQueue, mesh_handle: u32, mode: u8) {
        let idx = mesh_handle as usize;
        self.active_overlay_handle = Some(idx);

        if let Some(Some(h)) = self.overlay_handles.get_mut(idx) {
            let new_mode = OverlayMode::from_u8(mode);

            if h.mode != new_mode {
                h.mode = new_mode;
                h.selected.clear();
                if let Some(sel_buf) = &h.gpu.selection_buf {
                    write_selection(&queue, sel_buf, h.gpu.element_count, &[]);
                }
            }
        }
    }

    pub(super) fn get_overlay_selection(&self, mesh_handle: u32) -> Vec<u32> {
        self.overlay_handles
            .get(mesh_handle as usize)
            .and_then(|o| o.as_ref())
            .map(|h| h.selected.clone())
            .unwrap_or_default()
    }

    pub(super) fn remove_overlay(&mut self, mesh_handle: u32) {
        let idx = mesh_handle as usize;
        if self.active_overlay_handle == Some(idx) {
            self.active_overlay_handle = None;
        }
        if let Some(slot) = self.overlay_handles.get_mut(idx) {
            *slot = None;
        }
    }

    fn ensure_pick_pipelines(
        &mut self,
        device: &GpuDevice,
        camera_layout: &GpuBindGroupLayout,
        transform_layout: &GpuBindGroupLayout,
    ) -> Result<(), JsValue> {
        if self.gpu_pick_pipelines.is_some() {
            return Ok(());
        }

        let overlay = self.overlay_pipelines.as_ref().ok_or_else(|| {
            JsValue::from_str("ensure_pick_pipelines: overlay pipelines not ready")
        })?;

        self.gpu_pick_pipelines = Some(GpuPickPipelines::new(
            device,
            camera_layout, // group 0
            transform_layout,
            &overlay.selection_layout,
            &overlay.topo_layout,
        )?);

        Ok(())
    }

    pub(super) fn dispatch_pick_overlay(
        &mut self,
        device: &GpuDevice,
        queue: &GpuQueue,
        viewport_id: u32,
        mesh_handle: u32,
        object_index: u32,
        pixel_x: u32,
        pixel_y: u32,
        camera_bind_group: &GpuBindGroup,
        camera_layout: &GpuBindGroupLayout,
        transform_bg: &GpuBindGroup,
        transform_layout: &GpuBindGroupLayout,
        sample_count: u32,
        swapchain_format: Option<&GpuTextureFormat>,
        canvas_width: u32,
        canvas_height: u32,
        gpu_meshes: &[Option<GMesh>],
    ) -> Result<(), JsValue> {
        self.ensure_overlay_pipelines(
            device,
            camera_layout,
            transform_layout,
            sample_count,
            swapchain_format,
        )?;
        self.ensure_pick_pipelines(device, camera_layout, transform_layout)?;

        let idx = mesh_handle as usize;

        {
            if !self.pick_states.contains_key(&viewport_id) {
                self.pick_states
                    .insert(viewport_id, GpuPickState::new(device)?);
            }
            self.pick_states
                .get_mut(&viewport_id)
                .unwrap()
                .ensure_textures(device, canvas_width, canvas_height)?;
        }

        let mode = self.overlay_handles[idx].as_ref().unwrap().mode;

        let pos_buf = gpu_meshes
            .get(idx)
            .and_then(|o| o.as_ref())
            .and_then(|gm| gm.position_buffer.as_ref())
            .ok_or_else(|| JsValue::from_str("dispatch_pick: no GPU position buffer"))?
            .clone();

        let h = self.overlay_handles[idx].as_ref().unwrap();
        let gm_vertex_count = gpu_meshes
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
        let topo_bg: GpuBindGroup =
            {
                let h = self.overlay_handles[idx].as_ref().unwrap();
                let ph = h
                    .gpu
                    .placeholder_buf
                    .as_ref()
                    .ok_or_else(|| JsValue::from_str("dispatch_pick: placeholder missing"))?;

                match mode {
                    OverlayMode::Vertex => {
                        make_topo_bind_group(device, &overlay_pl.topo_layout, &pos_buf, ph, ph)
                    }
                    OverlayMode::Edge => {
                        let ep = h.gpu.edge_pairs_buf.as_ref().ok_or_else(|| {
                            JsValue::from_str("dispatch_pick: edge_pairs missing")
                        })?;
                        make_topo_bind_group(device, &overlay_pl.topo_layout, &pos_buf, ep, ph)
                    }
                    OverlayMode::Face => {
                        let fi = h.gpu.face_indices_buf.as_ref().ok_or_else(|| {
                            JsValue::from_str("dispatch_pick: face_indices missing")
                        })?;
                        let fid =
                            h.gpu.face_ids_buf.as_ref().ok_or_else(|| {
                                JsValue::from_str("dispatch_pick: face_ids missing")
                            })?;
                        make_topo_bind_group(device, &overlay_pl.topo_layout, &pos_buf, fi, fid)
                    }
                }
            };

        let camera_bg = camera_bind_group.clone();

        let zero_sel_bg = self.overlay_handles[idx]
            .as_ref()
            .unwrap()
            .gpu
            .zero_bind_group
            .as_ref()
            .ok_or_else(|| JsValue::from_str("dispatch_pick: zero_bind_group missing"))?
            .clone();

        let pick_pipelines = self.gpu_pick_pipelines.as_ref().unwrap();

        self.pick_states.get(&viewport_id).unwrap().dispatch(
            mode,
            pick_pipelines,
            device,
            queue,
            &camera_bg,
            transform_bg,
            &zero_sel_bg,
            &topo_bg,
            draw_count,
            object_index,
            pixel_x,
            pixel_y,
        )
    }

    /// Returns a JS Promise that resolves once the readback buffer is mapped.
    /// Await this before calling `finish_pick_overlay`.
    pub(super) fn map_pick_readback(&self, viewport_id: u32) -> Result<Promise, JsValue> {
        Ok(self
            .pick_states
            .get(&viewport_id)
            .ok_or_else(|| JsValue::from_str("map_pick_readback: no pick state for viewport"))?
            .map_readback_async())
    }

    /// Call after the Promise resolves. Reads hit ID, updates selection buffer.
    /// Returns `Some((element_id, mode))` on hit, `None` on miss.
    pub(super) fn finish_pick_overlay(
        &mut self,
        queue: &GpuQueue,
        mesh_handle: u32,
        viewport_id: u32,
        additive: bool,
    ) -> Option<(u32, OverlayMode)> {
        let hit_id = self.pick_states.get(&viewport_id)?.finish_map_read()?;

        let idx = mesh_handle as usize;
        let handle = self.overlay_handles.get_mut(idx)?.as_mut()?;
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
            write_selection(queue, sel_buf, handle.gpu.element_count, &handle.selected);
        }

        Some((hit_id, mode))
    }

    pub(super) fn dispatch_box_pick(
        &mut self,
        device: &GpuDevice,
        queue: &GpuQueue,
        viewport_id: u32,
        mesh_handle: u32,
        object_index: u32,
        x0: u32,
        y0: u32,
        x1: u32,
        y1: u32,
        camera_bind_group: &GpuBindGroup,
        camera_layout: &GpuBindGroupLayout,
        transform_bg: &GpuBindGroup,
        transform_layout: &GpuBindGroupLayout,
        sample_count: u32,
        swapchain_format: Option<&GpuTextureFormat>,
        canvas_width: u32,
        canvas_height: u32,
        gpu_meshes: &[Option<GMesh>],
    ) -> Result<(GpuBuffer, u32, u32), JsValue> {
        self.ensure_overlay_pipelines(
            device,
            camera_layout,
            transform_layout,
            sample_count,
            swapchain_format,
        )?;
        self.ensure_pick_pipelines(device, camera_layout, transform_layout)?;

        let idx = mesh_handle as usize;

        if !self.pick_states.contains_key(&viewport_id) {
            self.pick_states
                .insert(viewport_id, GpuPickState::new(device)?);
        }

        self.pick_states
            .get_mut(&viewport_id)
            .unwrap()
            .ensure_textures(device, canvas_width, canvas_height)?;

        let mode = self.overlay_handles[idx].as_ref().unwrap().mode;

        let pos_buf = gpu_meshes
            .get(idx)
            .and_then(|o| o.as_ref())
            .and_then(|gm| gm.position_buffer.as_ref())
            .ok_or_else(|| JsValue::from_str("box_pick: no GPU position buffer"))?
            .clone();

        let h = self.overlay_handles[idx].as_ref().unwrap();
        let gm_vertex_count = gpu_meshes
            .get(idx)
            .and_then(|o| o.as_ref())
            .map(|gm| gm.vertex_count)
            .unwrap_or(0);

        let draw_count = match mode {
            OverlayMode::Vertex => gm_vertex_count * 6,
            OverlayMode::Edge => h.gpu.edge_count * 6,
            OverlayMode::Face => h.gpu.face_tri_count * 3,
        };

        // Reuse topo bind group assembly — same as dispatch_pick_overlay
        let overlay_pl = self.overlay_pipelines.as_ref().unwrap();
        let topo_bg = {
            let h = self.overlay_handles[idx].as_ref().unwrap();
            let ph = h
                .gpu
                .placeholder_buf
                .as_ref()
                .ok_or_else(|| JsValue::from_str("box_pick: placeholder missing"))?;

            match mode {
                OverlayMode::Vertex => {
                    make_topo_bind_group(device, &overlay_pl.topo_layout, &pos_buf, ph, ph)
                }
                OverlayMode::Edge => {
                    let ep = h
                        .gpu
                        .edge_pairs_buf
                        .as_ref()
                        .ok_or_else(|| JsValue::from_str("box_pick: edge_pairs missing"))?;
                    make_topo_bind_group(device, &overlay_pl.topo_layout, &pos_buf, ep, ph)
                }
                OverlayMode::Face => {
                    let fi = h
                        .gpu
                        .face_indices_buf
                        .as_ref()
                        .ok_or_else(|| JsValue::from_str("box_pick: face_indices missing"))?;
                    let fid = h
                        .gpu
                        .face_ids_buf
                        .as_ref()
                        .ok_or_else(|| JsValue::from_str("box_pick: face_ids missing"))?;
                    make_topo_bind_group(device, &overlay_pl.topo_layout, &pos_buf, fi, fid)
                }
            }
        };

        let zero_sel_bg = self.overlay_handles[idx]
            .as_ref()
            .unwrap()
            .gpu
            .zero_bind_group
            .as_ref()
            .ok_or_else(|| JsValue::from_str("box_pick: zero_bind_group missing"))?
            .clone();

        let pick_pipelines = self.gpu_pick_pipelines.as_ref().unwrap();

        self.pick_states
            .get_mut(&viewport_id)
            .unwrap()
            .dispatch_box(
                mode,
                pick_pipelines,
                device,
                queue,
                &camera_bind_group,
                transform_bg,
                &zero_sel_bg,
                &topo_bg,
                draw_count,
                object_index,
                x0,
                y0,
                x1,
                y1,
            )
    }

    /// Call after the map Promise resolves. Returns all hit element IDs.
    pub(super) fn finish_box_pick(
        &mut self,
        queue: &GpuQueue,
        mesh_handle: u32,
        readback_buf: &GpuBuffer,
        rect_w: u32,
        rect_h: u32,
        additive: bool,
    ) -> Vec<u32> {
        use crate::core::picking::mesh_elements::pick_state::GpuPickState;
        let hits = GpuPickState::collect_box_hits(readback_buf, rect_w, rect_h);

        let idx = mesh_handle as usize;
        let Some(Some(handle)) = self.overlay_handles.get_mut(idx) else {
            return hits;
        };

        if additive {
            for &id in &hits {
                if !handle.selected.contains(&id) {
                    handle.selected.push(id);
                }
            }
        } else {
            handle.selected = hits.clone();
        }

        if let Some(sel_buf) = &handle.gpu.selection_buf {
            write_selection(queue, sel_buf, handle.gpu.element_count, &handle.selected);
        }

        hits
    }

    pub(super) fn pick_texture(&self, viewport_id: u32) -> Option<GpuTexture> {
        self.pick_states
            .get(&viewport_id)
            .and_then(|ps| ps.pick_texture().cloned())
    }

    pub(super) fn apply_overlay_selection(
        &mut self,
        queue: &GpuQueue,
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
            write_selection(&queue, sel_buf, h.gpu.element_count, indices);
        }
    }

    pub(super) fn overlay_pipelines(&self) -> Option<&OverlayPipelines> {
        self.overlay_pipelines.as_ref()
    }

    pub(super) fn overlay_handle(&self, idx: usize) -> Option<&OverlayHandle> {
        self.overlay_handles.get(idx).and_then(|o| o.as_ref())
    }

    fn ensure_object_pick_pipelines(
        &mut self,
        device: &GpuDevice,
        camera_layout: &GpuBindGroupLayout,
        object_layout: &GpuBindGroupLayout,
        transform_layout: &GpuBindGroupLayout,
        geometry_layout: &GpuBindGroupLayout,
    ) -> Result<(), JsValue> {
        if self.object_pick_pipelines.is_some() {
            return Ok(());
        }

        self.object_pick_pipelines = Some(ObjectPickPipelines::new(
            device,
            camera_layout,
            object_layout,
            transform_layout,
        )?);

        Ok(())
    }

    pub(super) fn dispatch_object_pick(
        &mut self,
        device: &GpuDevice,
        queue: &GpuQueue,
        viewport_id: u32,
        camera_bind_group: &GpuBindGroup,
        camera_layout: &GpuBindGroupLayout,
        geometry_layout: &GpuBindGroupLayout,
        object_bg: &GpuBindGroup,
        object_layout: &GpuBindGroupLayout,
        transform_bg: &GpuBindGroup,
        transform_layout: &GpuBindGroupLayout,
        canvas_width: u32,
        canvas_height: u32,
        gpu_meshes: &[Option<GMesh>],
        batches: &[MeshBatchRecord],
        pixel_x: u32,
        pixel_y: u32,
    ) -> Result<(), JsValue> {
        self.ensure_object_pick_pipelines(
            device,
            camera_layout,
            object_layout,
            transform_layout,
            geometry_layout,
        )?;

        if !self.object_pick_states.contains_key(&viewport_id) {
            self.object_pick_states
                .insert(viewport_id, ObjectPickState::new(device)?);
        }

        let pipelines = self
            .object_pick_pipelines
            .as_ref()
            .ok_or_else(|| JsValue::from_str("dispatch_object_pick: pipelines missing"))?;

        let state = self
            .object_pick_states
            .get_mut(&viewport_id)
            .ok_or_else(|| JsValue::from_str("dispatch_object_pick: state missing"))?;

        state.dispatch(
            pipelines,
            device,
            queue,
            camera_bind_group,
            object_bg,
            transform_bg,
            gpu_meshes,
            batches,
            pixel_x,
            pixel_y,
            canvas_width,
            canvas_height,
        )?;

        Ok(())
    }

    pub(super) fn map_object_pick_readback(&self, viewport_id: u32) -> Result<Promise, JsValue> {
        Ok(self
            .object_pick_states
            .get(&viewport_id)
            .ok_or_else(|| JsValue::from_str("map_object_pick_readback: no object pick state"))?
            .map_readback_async())
    }

    pub(super) fn finish_object_pick(&mut self, viewport_id: u32) -> Option<u32> {
        self.object_pick_states.get(&viewport_id)?.finish_map_read()
    }

    pub(super) fn object_pick_texture(&self, viewport_id: u32) -> Option<GpuTexture> {
        self.object_pick_states
            .get(&viewport_id)
            .and_then(|s| s.pick_texture())
            .cloned()
    }
}
