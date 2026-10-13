use crate::core::debugging::overlay2d::DebugColor;
use crate::core::error::ArtemisError;
use crate::state::{DEBUG, with_render_state};

pub fn debug_set_enabled(v: bool) {
    DEBUG.with(|d| d.borrow_mut().set_enabled(v));
}

pub fn debug_get_last_frame() -> String {
    DEBUG.with(|d| d.borrow().last_frame_json())
}

pub fn debug_get_all_frames() -> String {
    DEBUG.with(|d| d.borrow().all_frames_json())
}

pub fn debug_get_pending() -> String {
    DEBUG.with(|d| d.borrow().pending_json())
}

pub fn debug_flush() {
    DEBUG.with(|d| d.borrow_mut().flush());
}

pub fn debug_clear() {
    DEBUG.with(|d| d.borrow_mut().clear());
}

pub fn debug_draw_rect(
    x0: u32,
    y0: u32,
    x1: u32,
    y1: u32,
    r: f32,
    g: f32,
    b: f32,
    a: f32,
) -> Result<(), ArtemisError> {
    with_render_state(|render| {
        let viewport = render.viewport_ref(0)?;

        let color = DebugColor { r, g, b, a };

        render.debug_draw_list.push_rect_px(
            x0,
            y0,
            x1,
            y1,
            viewport.canvas_width(),
            viewport.canvas_height(),
            color,
        );

        Ok(())
    })?;

    Ok(())
}

pub fn debug_draw_crosshair(
    px: u32,
    py: u32,
    size_px: u32,
    r: f32,
    g: f32,
    b: f32,
    a: f32,
) -> Result<(), ArtemisError> {
    with_render_state(|render_state| {
        let viewport = render_state.viewport_ref(0)?;

        let color = DebugColor { r, g, b, a };

        render_state.debug_draw_list.push_crosshair_px(
            px,
            py,
            viewport.canvas_width(),
            viewport.canvas_height(),
            size_px,
            color,
        );

        Ok(())
    })?;

    Ok(())
}

pub fn debug_draw_clear() -> Result<(), ArtemisError> {
    with_render_state(|render_state| {
        render_state.debug_draw_list.clear();
        Ok(())
    })?;

    Ok(())
}

// Texture inspector

pub fn debug_list_textures() -> Result<String, ArtemisError> {
    let texture_list = with_render_state(|render_state| Ok(render_state.debug_list_textures()))?;

    Ok(texture_list)
}

pub async fn debug_capture_texture(name: String) -> Result<Vec<u8>, ArtemisError> {
    let capture = with_render_state(|render_state| render_state.debug_capture_texture(&name))?;

    let bytes = capture.await?;

    Ok(bytes)
}
