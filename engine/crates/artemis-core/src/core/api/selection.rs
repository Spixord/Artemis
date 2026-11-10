use crate::core::engine::ArtemisCore;
use crate::core::nodes::render::error::RenderError;
use crate::core::nodes::render::states::render::RenderState;
use crate::core::runtime::types::{PendingBoxPick, PendingSelectionPick};
use artemis_shared::handles::ObjectHandle;
use js_sys::Uint32Array;
use wasm_bindgen::JsValue;
use wasm_bindgen_futures::JsFuture;
use web_sys::{GpuBindGroup, GpuBindGroupLayout};

pub fn queue_selection_pick(engine: &mut ArtemisCore, pixel_x: u32, pixel_y: u32, additive: bool) {
    engine
        .execution_mut()
        .runtime_mut()
        .set_pending_selection_pick(PendingSelectionPick {
            pixel_x,
            pixel_y,
            additive,
        });
}

pub fn queue_box_select_pick(
    engine: &mut ArtemisCore,
    x0: u32,
    y0: u32,
    x1: u32,
    y1: u32,
    additive: bool,
) {
    engine
        .execution_mut()
        .runtime_mut()
        .set_pending_box_pick(PendingBoxPick {
            x0,
            y0,
            x1,
            y1,
            additive,
        });
}

/// Returns the current selection as a Uint32Array of element indices for the given mesh.
pub fn get_overlay_selection(render_state: &RenderState, mesh_handle: u32) -> Uint32Array {
    let selection = render_state.get_overlay_selection(mesh_handle);

    let arr = Uint32Array::new_with_length(selection.len() as u32);
    arr.copy_from(&selection);
    arr
}

pub fn set_node_selection_data(
    engine: &mut ArtemisCore,
    node_id: u32,
    element_type: u8,
    indices: Uint32Array,
) {
    let mut values = vec![0u32; indices.length() as usize];
    indices.copy_to(&mut values);

    engine
        .execution_mut()
        .runtime_mut()
        .set_node_selection_data(node_id, element_type, values);
}

pub fn get_node_selection_indices(engine: &ArtemisCore, node_id: u32) -> Uint32Array {
    let indices = engine
        .execution()
        .runtime()
        .node_selection_indices(node_id)
        .unwrap_or_default();

    let result = Uint32Array::new_with_length(indices.len() as u32);
    result.copy_from(indices);
    result
}

pub fn get_node_selection_element_type(engine: &ArtemisCore, node_id: u32) -> u32 {
    engine
        .execution()
        .runtime()
        .node_selection_element_type(node_id)
        .unwrap_or(u8::MAX) as u32
}

pub fn get_selection_node_ids(engine: &ArtemisCore) -> Uint32Array {
    let ids = engine.execution().runtime().selection_node_ids();

    let result = Uint32Array::new_with_length(ids.len() as u32);

    for (index, node_id) in ids.iter().enumerate() {
        result.set_index(index as u32, *node_id);
    }

    result
}

pub async fn pick_object(
    render_state: &mut RenderState,
    viewport_id: u32,
    pixel_x: u32,
    pixel_y: u32,
) -> u32 {
    type ViewportParams = (GpuBindGroup, GpuBindGroupLayout, u32, u32);

    let params: Result<ViewportParams, RenderError> = (|| {
        let viewport = render_state.viewport_ref(viewport_id)?;
        Ok((
            viewport.camera_bind_group()?.clone(),
            viewport.camera_layout().clone(),
            viewport.canvas_width(),
            viewport.canvas_height(),
        ))
    })();

    let Ok((camera_bind_group, camera_layout, canvas_width, canvas_height)) = params else {
        return u32::MAX;
    };

    if let Err(e) = render_state.dispatch_object_pick(
        viewport_id,
        &camera_bind_group,
        camera_layout,
        canvas_width,
        canvas_height,
        pixel_x,
        pixel_y,
    ) {
        web_sys::console::error_1(&JsValue::from_str(&format!(
            "dispatch_object_pick failed: {:?}",
            e
        )));
        return u32::MAX;
    }

    let promise = match render_state.map_object_pick_readback(viewport_id) {
        Ok(promise) => promise,
        Err(e) => {
            web_sys::console::error_1(&JsValue::from_str(&format!(
                "map_object_pick_readback failed: {:?}",
                e
            )));
            return u32::MAX;
        }
    };

    if JsFuture::from(promise).await.is_err() {
        return u32::MAX;
    }

    render_state
        .finish_object_pick(viewport_id, false)
        .map(|handle| handle.0)
        .unwrap_or(u32::MAX)
}

pub fn set_selected_handle(render_state: &mut RenderState, handle: u32) {
    render_state.set_selected_handle(if handle == u32::MAX {
        None
    } else {
        Some(ObjectHandle(handle))
    });
}

pub fn set_outline_params(
    render_state: &mut RenderState,
    outline_px: f32,
    red: f32,
    green: f32,
    blue: f32,
    alpha: f32,
) {
    if let Err(e) = render_state.set_outline_params(outline_px, red, green, blue, alpha) {
        web_sys::console::error_1(&JsValue::from_str(&format!(
            "set_outline_params failed: {:?}",
            e
        )));
    }
}

pub fn remove_overlay(render_state: &mut RenderState, object_handle: u32) {
    render_state.remove_overlay(ObjectHandle(object_handle));
}

pub fn set_overlay_mode(render_state: &mut RenderState, object_handle: u32, mode: u8) {
    render_state.set_overlay_mode(ObjectHandle(object_handle), mode);
}
pub fn get_overlay_mode(render_state: &RenderState, object_handle: u32) -> u8 {
    render_state.get_overlay_mode(ObjectHandle(object_handle))
}
