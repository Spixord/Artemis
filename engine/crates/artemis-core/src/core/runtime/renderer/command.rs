use crate::core::error::ArtemisError;
use crate::core::nodes::render::error::RenderError;
use crate::core::nodes::render::states::render::RenderState;
use crate::core::picking::mesh_elements::state::OverlayMode;
use crate::core::runtime::frame::{GraphFrame, MeshUpload, PickResult};
use crate::core::runtime::types::{RenderCommand, SelectionValue};
use artemis_plugin_api::ObjectHandle;
use js_sys::Promise;
use std::collections::hash_map::Entry;
use wasm_bindgen::sys::Undefined;
use web_sys::GpuBuffer;

enum PickKind {
    Pixel {
        viewport_id: u32,
    },
    Box {
        readback: GpuBuffer,
        rect_w: u32,
        rect_h: u32,
    },
}

pub struct PickTicket {
    pub promise: Promise<Undefined>,
    kind: PickKind,
    additive: bool,
    node_id: u32,
    selection: SelectionValue,
    display_revision: u64,
    object_handle: ObjectHandle,
}

/// The viewport must already exist (set_canvas_context) before the first frame.
pub fn apply_graph_frame(
    gpu: &mut RenderState,
    viewport_id: u32,
    frame: GraphFrame,
) -> Result<Vec<PickTicket>, ArtemisError> {
    upload_meshes(gpu, viewport_id, frame.mesh_uploads)?;

    if let Some(scene) = frame.scene {
        gpu.sync_scene(scene.snapshot, scene.revision)?;
    }

    dispatch_render_commands(gpu, viewport_id, frame.commands)
}

fn upload_meshes(
    gpu: &mut RenderState,
    viewport_id: u32,
    uploads: Vec<MeshUpload>,
) -> Result<(), RenderError> {
    let mut batch = gpu.take_pending_uploads();

    for upload in uploads {
        match batch.entry(upload.handle) {
            Entry::Occupied(mut existing) => existing.get_mut().merge(upload),
            Entry::Vacant(slot) => {
                slot.insert(upload);
            }
        }
    }

    if batch.is_empty() {
        return Ok(());
    }

    let context = (|| -> Result<_, RenderError> {
        let viewport = gpu.viewport_ref(viewport_id)?;
        Ok((
            viewport.camera_layout().clone(),
            viewport.sample_count(),
            viewport.swapchain_format()?.clone(),
        ))
    })();

    // The graph has already advanced its sent-revision state, so nothing may be dropped.
    let (camera_layout, sample_count, swapchain_format) = match context {
        Ok(context) => context,
        Err(_) => {
            for (_, upload) in batch {
                gpu.defer_upload(upload);
            }
            return Ok(());
        }
    };

    for (handle, mut upload) in batch {
        if let Err(error) = gpu.upload_mesh(&upload) {
            web_sys::console::error_1(
                &format!("mesh {} upload failed, will retry: {:?}", handle.0, error).into(),
            );
            gpu.defer_upload(upload);
            continue;
        }

        if let Some(cpu) = upload.overlay.take() {
            gpu.rebuild_overlay(
                &camera_layout,
                sample_count,
                &swapchain_format,
                handle.0,
                cpu,
            );
        }
    }

    Ok(())
}

fn dispatch_render_commands(
    gpu: &mut RenderState,
    viewport_id: u32,
    commands: Vec<RenderCommand>,
) -> Result<Vec<PickTicket>, ArtemisError> {
    let mut tickets = Vec::new();

    for command in commands {
        match command {
            RenderCommand::ApplyOverlaySelection {
                mesh_handle,
                mode,
                indices,
            } => {
                gpu.apply_overlay_selection(
                    mesh_handle.0 as usize,
                    OverlayMode::from_u8(mode),
                    &indices,
                );
            }

            RenderCommand::DispatchPixelPick {
                node_id,
                selection,
                display_revision,
                object_handle,
                pixel_x,
                pixel_y,
                additive,
            } => {
                let viewport = get_pick_viewport_context(gpu, viewport_id)?;
                if viewport.width == 0 || viewport.height == 0 {
                    continue;
                }
                let (Some(px), Some(py)) = (
                    to_pixel(pixel_x, viewport.width),
                    to_pixel(pixel_y, viewport.height),
                ) else {
                    continue;
                };

                gpu.apply_overlay_selection(
                    selection.owner_mesh.0 as usize,
                    OverlayMode::from_u8(selection.element_type),
                    &selection.indices,
                );

                gpu.dispatch_pick_overlay(
                    viewport_id,
                    viewport.camera_bind_group,
                    viewport.camera_layout,
                    viewport.sample_count,
                    viewport.swapchain_format,
                    viewport.width,
                    viewport.height,
                    object_handle,
                    px,
                    py,
                )?;

                tickets.push(PickTicket {
                    promise: gpu.map_pick_readback(viewport_id)?,
                    kind: PickKind::Pixel { viewport_id },
                    additive,
                    node_id,
                    selection,
                    display_revision,
                    object_handle,
                });
            }

            RenderCommand::DispatchBoxPick {
                node_id,
                selection,
                display_revision,
                object_handle,
                x0,
                y0,
                x1,
                y1,
                additive,
            } => {
                let viewport = get_pick_viewport_context(gpu, viewport_id)?;
                if viewport.width == 0 || viewport.height == 0 {
                    continue;
                }
                let (Some(mut x0), Some(mut y0), Some(mut x1), Some(mut y1)) = (
                    to_box_pixel(x0, viewport.width),
                    to_box_pixel(y0, viewport.height),
                    to_box_pixel(x1, viewport.width),
                    to_box_pixel(y1, viewport.height),
                ) else {
                    continue;
                };
                if x0 > x1 {
                    std::mem::swap(&mut x0, &mut x1);
                }
                if y0 > y1 {
                    std::mem::swap(&mut y0, &mut y1);
                }

                gpu.apply_overlay_selection(
                    selection.owner_mesh.0 as usize,
                    OverlayMode::from_u8(selection.element_type),
                    &selection.indices,
                );

                let (readback, rect_w, rect_h) = gpu.dispatch_box_pick(
                    viewport_id,
                    viewport.camera_bind_group,
                    viewport.camera_layout,
                    viewport.sample_count,
                    viewport.swapchain_format,
                    viewport.width,
                    viewport.height,
                    object_handle,
                    x0,
                    y0,
                    x1,
                    y1,
                )?;

                if rect_w == 0 || rect_h == 0 {
                    continue;
                }

                tickets.push(PickTicket {
                    promise: readback.map_async(1), // GPUMapMode.READ
                    kind: PickKind::Box {
                        readback,
                        rect_w,
                        rect_h,
                    },
                    additive,
                    node_id,
                    selection,
                    display_revision,
                    object_handle,
                });
            }
        }
    }

    Ok(tickets)
}

/// Call only after `ticket.promise` has resolved.
pub fn finish_pick(gpu: &mut RenderState, ticket: PickTicket) -> PickResult {
    let mesh = ticket.selection.owner_mesh.0;

    let (indices, element_type) = match ticket.kind {
        PickKind::Pixel { viewport_id } => {
            let hit = gpu.finish_pick_overlay(mesh, viewport_id, ticket.additive);
            (
                gpu.get_overlay_selection(mesh),
                hit.map(|(_, mode)| mode as u8)
                    .unwrap_or(ticket.selection.element_type),
            )
        }
        PickKind::Box {
            readback,
            rect_w,
            rect_h,
        } => {
            gpu.finish_box_pick(mesh, &readback, rect_w, rect_h, ticket.additive);
            (
                gpu.get_overlay_selection(mesh),
                ticket.selection.element_type,
            )
        }
    };

    PickResult {
        node_id: ticket.node_id,
        selection: ticket.selection,
        display_revision: ticket.display_revision,
        object_handle: ticket.object_handle,
        indices,
        element_type,
    }
}

struct PickViewportContext {
    camera_bind_group: web_sys::GpuBindGroup,
    camera_layout: web_sys::GpuBindGroupLayout,
    sample_count: u32,
    swapchain_format: web_sys::GpuTextureFormat,
    width: u32,
    height: u32,
}

fn get_pick_viewport_context(
    gpu: &RenderState,
    viewport_id: u32,
) -> Result<PickViewportContext, RenderError> {
    let viewport = gpu.viewport_ref(viewport_id)?;

    Ok(PickViewportContext {
        camera_bind_group: viewport.camera_bind_group()?.clone(),
        camera_layout: viewport.camera_layout().clone(),
        sample_count: viewport.sample_count(),
        swapchain_format: viewport.swapchain_format()?.clone(),
        width: viewport.canvas_width(),
        height: viewport.canvas_height(),
    })
}

fn to_pixel(value: f64, extent: u32) -> Option<u32> {
    if !value.is_finite() || value < 0.0 || value >= extent as f64 {
        return None;
    }

    Some(value.floor() as u32)
}

fn to_box_pixel(value: f64, extent: u32) -> Option<u32> {
    if !value.is_finite() || extent == 0 {
        return None;
    }

    Some(value.floor().clamp(0.0, (extent - 1) as f64) as u32)
}
