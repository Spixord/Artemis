use crate::core::error::ArtemisError;
use crate::core::nodes::render::error::RenderError;
use crate::state::RENDER_STATE;
use web_sys::{GpuCanvasContext, GpuTextureFormat};

pub fn set_canvas_context(
    viewport_id: u32,
    ctx: GpuCanvasContext,
    format: GpuTextureFormat,
    width: u32,
    height: u32,
) -> Result<(), ArtemisError> {
    RENDER_STATE.with(|state| {
        let mut state = state.borrow_mut();

        let render_state = state.as_mut().ok_or(RenderError::RenderStateUnavailable)?;

        render_state.set_canvas_context(viewport_id, ctx, format, width, height)?;

        Ok(())
    })
}

pub fn on_canvas_resize(viewport_id: u32, width: u32, height: u32) -> Result<(), ArtemisError> {
    RENDER_STATE.with(|state| {
        let mut state = state.borrow_mut();

        let render_state = state.as_mut().ok_or(RenderError::RenderStateUnavailable)?;

        render_state.on_canvas_resize(viewport_id, width, height)?;

        Ok(())
    })
}

pub fn set_grid_visible(viewport_id: u32, visible: bool) -> Result<(), ArtemisError> {
    RENDER_STATE.with(|state| {
        let mut state = state.borrow_mut();

        let render_state = state.as_mut().ok_or(RenderError::RenderStateUnavailable)?;

        render_state.set_grid_visible(viewport_id, visible)?;

        Ok(())
    })
}

pub fn get_grid_visible(viewport_id: u32) -> bool {
    RENDER_STATE.with(|state| {
        state
            .borrow()
            .as_ref()
            .map(|render_state| render_state.get_grid_visible(viewport_id))
            .unwrap_or(true)
    })
}
