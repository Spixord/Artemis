use crate::core::picking::mesh_elements::state::OverlayMode;
use crate::core::runtime::executor::handler::OpFrame;
use crate::core::runtime::types::{SelectionValue, Tape};
use artemis_plugin_api::{NodeHandle, PortRuntimeValue};
use wasm_bindgen_futures::{JsFuture, spawn_local};

pub fn selection_group_handler(viewport_id: u32, op_idx: usize, tape: &Tape, frame: &mut OpFrame) {
    let input_base = tape.input_base[op_idx] as usize;
    let output_base = tape.output_base[op_idx] as usize;

    let node_id = tape.output_owner.get(output_base).copied().unwrap_or(0);

    let view = match tape.view_semantics.get(&node_id).copied() {
        Some(v) => v,
        None => return,
    };

    let mesh_reg = tape.inputs.get(input_base).copied().unwrap_or_default() as usize;
    let query_mode = tape.inputs.get(input_base + 1).copied().unwrap_or(0);
    let elem_type_baked = tape.inputs.get(input_base + 2).copied().unwrap_or(2) as u8;

    let mesh_handle = match frame.resources().values().get(mesh_reg) {
        Some(PortRuntimeValue::Mesh(h)) => *h,
        _ => return,
    };

    let current_object_handle = frame.runtime().current_object_handle();

    let topo_version = frame
        .resources()
        .mesh_pool()
        .get(mesh_handle)
        .map(|m| m.topology_version())
        .unwrap_or(0);

    let is_display = frame.runtime().display_node() == Some(NodeHandle(node_id));

    let mut indices = frame
        .runtime()
        .node_selection(node_id)
        .filter(|s| s.element_type == elem_type_baked)
        .map(|s| s.indices.clone())
        .unwrap_or_default();

    match query_mode {
        0 => {
            if !view.pickable {
                return;
            }

            if !is_display {
                // Non-display nodes: preserve CPU state, no GPU/pick interaction
                let sv = SelectionValue {
                    owner_mesh: mesh_handle,
                    element_type: elem_type_baked,
                    topo_version,
                    indices,
                };
                frame.runtime_mut().set_node_selection(node_id, sv.clone());
                return;
            }

            let box_pick_opt = frame.runtime_mut().take_pending_box_pick();
            if let Some(bp) = box_pick_opt {
                let display_revision = frame.runtime().display_revision();

                let result = crate::state::with_render_state(|render_state| {
                    let (
                        swapchain_format,
                        camera_bind_group,
                        camera_layout,
                        sample_count,
                        canvas_width,
                        canvas_height,
                    ) = {
                        let viewport = render_state.viewport_ref(viewport_id)?;
                        (
                            viewport.swapchain_format().cloned()?,
                            viewport.camera_bind_group()?.clone(),
                            viewport.camera_layout().clone(),
                            viewport.sample_count(),
                            viewport.canvas_width(),
                            viewport.canvas_height(),
                        )
                    };

                    let (readback, rw, rh) = render_state.dispatch_box_pick(
                        viewport_id,
                        camera_bind_group,
                        camera_layout,
                        sample_count,
                        swapchain_format,
                        canvas_width,
                        canvas_height,
                        current_object_handle.unwrap_or_default(),
                        bp.x0,
                        bp.y0,
                        bp.x1,
                        bp.y1,
                    )?;

                    let map_promise = readback.map_async_with_u32(web_sys::gpu_map_mode::READ, 0);
                    Ok((map_promise, readback, rw, rh))
                });

                if let Ok((map_promise, readback_buf, rw, rh)) = result {
                    let runtime = frame.runtime_handle();
                    let additive = bp.additive;
                    spawn_local(async move {
                        if JsFuture::from(map_promise).await.is_err() {
                            return;
                        }
                        let selected = crate::state::with_render_state(|render_state| {
                            Ok(render_state.finish_box_pick(
                                mesh_handle.0,
                                &readback_buf,
                                rw,
                                rh,
                                additive,
                            ))
                        })
                        .unwrap_or_default();

                        let mut rt = runtime.borrow_mut();
                        if rt.display_revision() != display_revision
                            || rt.display_node() != Some(NodeHandle(node_id))
                        {
                            return;
                        }
                        let sv = SelectionValue {
                            owner_mesh: mesh_handle,
                            element_type: elem_type_baked,
                            topo_version,
                            indices: selected,
                        };
                        rt.set_node_selection(node_id, sv);
                    });
                }
                return;
            }

            let pick_opt = frame.runtime_mut().take_pending_selection_pick();

            let pick = match pick_opt {
                None => {
                    let mode = OverlayMode::from_u8(elem_type_baked);
                    if let Some(render_state) = frame.ctx_mut().render_state.as_deref_mut() {
                        render_state.apply_overlay_selection(
                            mesh_handle.0 as usize,
                            mode,
                            &indices,
                        );
                    }
                    let sv = SelectionValue {
                        owner_mesh: mesh_handle,
                        element_type: elem_type_baked,
                        topo_version,
                        indices,
                    };
                    frame.runtime_mut().set_node_selection(node_id, sv.clone());
                    return;
                }
                Some(p) => p,
            };

            let display_revision = frame.runtime().display_revision();

            let promise = match crate::state::with_render_state(|render_state| {
                let (
                    swapchain_format,
                    camera_bind_group,
                    camera_layout,
                    sample_count,
                    canvas_width,
                    canvas_height,
                ) = {
                    let viewport = render_state.viewport_ref(viewport_id)?;
                    (
                        viewport.swapchain_format().cloned()?,
                        viewport.camera_bind_group()?.clone(),
                        viewport.camera_layout().clone(),
                        viewport.sample_count(),
                        viewport.canvas_width(),
                        viewport.canvas_height(),
                    )
                };

                render_state.dispatch_pick_overlay(
                    viewport_id,
                    camera_bind_group,
                    camera_layout,
                    sample_count,
                    swapchain_format,
                    canvas_width,
                    canvas_height,
                    current_object_handle.unwrap_or_default(),
                    pick.pixel_x,
                    pick.pixel_y,
                )?;

                render_state.map_pick_readback(viewport_id)
            }) {
                Ok(promise) => promise,
                Err(error) => {
                    return;
                }
            };

            let runtime = frame.runtime_handle();
            spawn_local(async move {
                if JsFuture::from(promise).await.is_err() {
                    return;
                }

                let selected = crate::state::with_render_state(|render_state| {
                    let _ =
                        render_state.finish_pick_overlay(mesh_handle.0, viewport_id, pick.additive);
                    Ok(render_state.get_overlay_selection(mesh_handle.0))
                })
                .unwrap_or_default();

                let mut rt = runtime.borrow_mut();

                if rt.display_revision() != display_revision
                    || rt.display_node() != Some(NodeHandle(node_id))
                {
                    return;
                }

                let sv = SelectionValue {
                    owner_mesh: mesh_handle,
                    element_type: elem_type_baked,
                    topo_version,
                    indices: selected,
                };
                // node_id is stable; out_reg feeds downstream nodes in this tape run.
                rt.set_node_selection(node_id, sv.clone());
            });

            return;
        }
        2 => {}
        3 => {
            indices.clear();
        }
        _ => {}
    }

    if is_display {
        if let Some(gpu) = frame.ctx_mut().render_state.as_deref_mut() {
            let mode = OverlayMode::from_u8(elem_type_baked);
            gpu.apply_overlay_selection(mesh_handle.0 as usize, mode, &[]);
            gpu.apply_overlay_selection(mesh_handle.0 as usize, mode, &indices);
        }
    }

    let sv = SelectionValue {
        owner_mesh: mesh_handle,
        element_type: elem_type_baked,
        topo_version,
        indices,
    };
    frame.runtime_mut().set_node_selection(node_id, sv.clone());
}
