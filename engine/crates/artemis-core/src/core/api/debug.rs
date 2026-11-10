use crate::core::debugging::overlay2d::DebugColor;
use crate::core::engine::ArtemisCore;
use crate::core::error::ArtemisError;
use crate::core::nodes::render::error::RenderError;
use crate::core::nodes::render::states::render::RenderState;

pub fn debug_set_enabled(engine: &mut ArtemisCore, v: bool) {
    engine.debug_mut().set_enabled(v);
}

pub fn debug_get_last_frame(engine: &ArtemisCore) -> String {
    engine.debug().last_frame_json()
}

pub fn debug_get_all_frames(engine: &ArtemisCore) -> String {
    engine.debug().all_frames_json()
}

pub fn debug_get_pending(engine: &ArtemisCore) -> String {
    engine.debug().pending_json()
}

pub fn debug_flush(engine: &mut ArtemisCore) {
    engine.debug_mut().flush();
}

pub fn debug_clear(engine: &mut ArtemisCore) {
    engine.debug_mut().clear();
}

pub fn debug_draw_rect(
    render_state: &mut RenderState,
    x0: u32,
    y0: u32,
    x1: u32,
    y1: u32,
    r: f32,
    g: f32,
    b: f32,
    a: f32,
) -> Result<(), ArtemisError> {
    let (canvas_width, canvas_height) = {
        let viewport = render_state.viewport_ref(0).map_err(RenderError::from)?;

        (viewport.canvas_width(), viewport.canvas_height())
    };

    let color = DebugColor { r, g, b, a };

    render_state
        .debug_draw_list
        .push_rect_px(x0, y0, x1, y1, canvas_width, canvas_height, color);

    Ok(())
}

pub fn debug_draw_crosshair(
    render_state: &mut RenderState,
    px: u32,
    py: u32,
    size_px: u32,
    r: f32,
    g: f32,
    b: f32,
    a: f32,
) -> Result<(), ArtemisError> {
    let (canvas_width, canvas_height) = {
        let viewport = render_state.viewport_ref(0).map_err(RenderError::from)?;

        (viewport.canvas_width(), viewport.canvas_height())
    };

    let color = DebugColor { r, g, b, a };

    render_state.debug_draw_list.push_crosshair_px(
        px,
        py,
        canvas_width,
        canvas_height,
        size_px,
        color,
    );

    Ok(())
}

pub fn debug_draw_clear(render_state: &mut RenderState) -> Result<(), ArtemisError> {
    render_state.debug_draw_list.clear();
    Ok(())
}

// Renderer-side texture inspection

pub fn debug_list_textures(render_state: &RenderState) -> Result<String, ArtemisError> {
    Ok(render_state.debug_list_textures())
}

pub fn debug_capture_texture(
    render_state: &RenderState,
    name: &str,
) -> Result<impl Future<Output = Result<Vec<u8>, ArtemisError>> + 'static, ArtemisError> {
    let capture = render_state.debug_capture_texture(name)?;

    Ok(async move { Ok(capture.await?) })
}
