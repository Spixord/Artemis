use crate::core::error::ArtemisError;
use crate::core::nodes::render::states::render::RenderState;
use web_sys::{GpuCanvasContext, GpuTextureFormat};

pub fn set_canvas_context(
    render_state: &mut RenderState,
    viewport_id: u32,
    ctx: GpuCanvasContext,
    format: GpuTextureFormat,
    width: u32,
    height: u32,
) -> Result<(), ArtemisError> {
    render_state.set_canvas_context(viewport_id, ctx, format, width, height)?;

    Ok(())
}

pub fn on_canvas_resize(
    render_state: &mut RenderState,
    viewport_id: u32,
    width: u32,
    height: u32,
) -> Result<(), ArtemisError> {
    render_state.on_canvas_resize(viewport_id, width, height)?;

    Ok(())
}

pub fn set_grid_visible(
    render_state: &mut RenderState,
    viewport_id: u32,
    visible: bool,
) -> Result<(), ArtemisError> {
    render_state.set_grid_visible(viewport_id, visible)?;

    Ok(())
}

pub fn get_grid_visible(render_state: &RenderState, viewport_id: u32) -> bool {
    render_state.get_grid_visible(viewport_id)
}

pub fn set_grid_scale(
    render_state: &mut RenderState,
    viewport_id: u32,
    scale: f32,
) -> Result<(), ArtemisError> {
    render_state.set_grid_scale(viewport_id, scale)?;
    Ok(())
}
