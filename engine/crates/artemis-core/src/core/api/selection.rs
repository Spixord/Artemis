use crate::core::nodes::render::error::RenderError;
use crate::core::runtime::types::{PendingBoxPick, PendingSelectionPick};
use crate::state::{EXECUTION_STATE, RENDER_STATE, with_render_state};
use artemis_shared::handles::ObjectHandle;
use js_sys::Uint32Array;
use wasm_bindgen::JsValue;
use wasm_bindgen_futures::JsFuture;
use web_sys::{GpuBindGroup, GpuBindGroupLayout};

pub async fn pick_object(viewport_id: u32, pixel_x: u32, pixel_y: u32) -> u32 {
    type ViewportParams = (GpuBindGroup, GpuBindGroupLayout, u32, u32);

    let params: Result<ViewportParams, RenderError> = with_render_state(|render_state| {
        let viewport = render_state.viewport_ref(viewport_id)?;
        Ok((
            viewport.camera_bind_group()?.clone(),
            viewport.camera_layout().clone(),
            viewport.canvas_width(),
            viewport.canvas_height(),
        ))
    });

    let Ok((camera_bind_group, camera_layout, canvas_width, canvas_height)) = params else {
        return u32::MAX;
    };

    let promise = with_render_state(|render_state| {
        render_state.dispatch_object_pick(
            viewport_id,
            &camera_bind_group,
            camera_layout,
            canvas_width,
            canvas_height,
            pixel_x,
            pixel_y,
        )?;

        render_state.map_object_pick_readback(viewport_id)
    });

    let Ok(p) = promise else {
        return u32::MAX;
    };

    if JsFuture::from(p).await.is_err() {
        return u32::MAX;
    }

    with_render_state(|render_state| {
        Ok(render_state
            .finish_object_pick(viewport_id, false)
            .map(|handle| handle.0))
    })
    .unwrap_or(None)
    .unwrap_or(u32::MAX)
}

pub fn queue_selection_pick(pixel_x: u32, pixel_y: u32, additive: bool) {
    EXECUTION_STATE.with(|state| {
        let state = state.borrow();
        state
            .runtime()
            .borrow_mut()
            .set_pending_selection_pick(PendingSelectionPick {
                pixel_x,
                pixel_y,
                additive,
            });
    });
}

pub fn queue_box_select_pick(x0: u32, y0: u32, x1: u32, y1: u32, additive: bool) {
    EXECUTION_STATE.with(|state| {
        let state = state.borrow();
        state
            .runtime()
            .borrow_mut()
            .set_pending_box_pick(PendingBoxPick {
                x0,
                y0,
                x1,
                y1,
                additive,
            });
    });
}

/// Returns the current selection as a Uint32Array of element indices for the given mesh.
pub fn get_overlay_selection(mesh_handle: u32) -> Uint32Array {
    RENDER_STATE.with(|g| {
        let selection = g
            .borrow()
            .as_ref()
            .map(|gpu| gpu.get_overlay_selection(mesh_handle))
            .unwrap_or_default();
        let arr = Uint32Array::new_with_length(selection.len() as u32);
        arr.copy_from(&selection);
        arr
    })
}

pub fn set_node_selection_data(node_id: u32, element_type: u8, indices: Uint32Array) {
    let mut values = vec![0u32; indices.length() as usize];
    indices.copy_to(&mut values);

    EXECUTION_STATE.with(|state| {
        state
            .borrow()
            .runtime()
            .borrow_mut()
            .set_node_selection_data(node_id, element_type, values);
    });
}

pub fn get_node_selection_indices(node_id: u32) -> Uint32Array {
    EXECUTION_STATE.with(|state| {
        let runtime = state.borrow().runtime();
        let runtime = runtime.borrow();

        let indices = runtime.node_selection_indices(node_id).unwrap_or_default();

        let result = Uint32Array::new_with_length(indices.len() as u32);
        result.copy_from(indices);
        result
    })
}

pub fn get_node_selection_element_type(node_id: u32) -> u32 {
    EXECUTION_STATE.with(|state| {
        state
            .borrow()
            .runtime()
            .borrow()
            .node_selection_element_type(node_id)
            .unwrap_or(u8::MAX) as u32
    })
}

pub fn get_selection_node_ids() -> Uint32Array {
    EXECUTION_STATE.with(|state| {
        let runtime = state.borrow().runtime();
        let runtime = runtime.borrow();

        let ids = runtime.selection_node_ids();

        let result = Uint32Array::new_with_length(ids.len() as u32);

        for (index, node_id) in ids.iter().enumerate() {
            result.set_index(index as u32, *node_id);
        }

        result
    })
}

pub fn set_selected_handle(handle: u32) {
    RENDER_STATE.with(|g| {
        if let Some(gpu) = g.borrow_mut().as_mut() {
            gpu.set_selected_handle(if handle == u32::MAX {
                None
            } else {
                Some(ObjectHandle(handle))
            });
        }
    });
}

pub fn set_outline_params(outline_px: f32, red: f32, green: f32, blue: f32, alpha: f32) {
    RENDER_STATE.with(|g| {
        if let Some(gpu) = g.borrow_mut().as_mut() {
            if let Err(e) = gpu.set_outline_params(outline_px, red, green, blue, alpha) {
                web_sys::console::error_1(&JsValue::from_str(&format!(
                    "set_outline_params failed: {:?}",
                    e
                )));
            }
        }
    });
}

pub fn remove_overlay(object_handle: u32) {
    RENDER_STATE.with(|g| {
        if let Some(gpu) = g.borrow_mut().as_mut() {
            gpu.remove_overlay(ObjectHandle(object_handle));
        }
    });
}

pub fn set_overlay_mode(object_handle: u32, mode: u8) {
    RENDER_STATE.with(|g| {
        if let Some(gpu) = g.borrow_mut().as_mut() {
            gpu.set_overlay_mode(ObjectHandle(object_handle), mode);
        }
    });
}

pub fn get_overlay_mode(object_handle: u32) -> u8 {
    RENDER_STATE.with(|g| {
        g.borrow()
            .as_ref()
            .map(|gpu| gpu.get_overlay_mode(ObjectHandle(object_handle)))
            .unwrap_or(2)
    })
}
