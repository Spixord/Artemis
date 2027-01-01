use crate::core::error::ArtemisError;
use crate::core::nodes::render::states::render::RenderState;
use crate::core::shading::shading::ShadingMode;
use js_sys::{Float32Array, Uint8Array};

pub fn upload_matcap(
    render_state: &mut RenderState,
    rgba: &Uint8Array,
    width: u32,
    height: u32,
) -> Result<(), ArtemisError> {
    let bytes = rgba.to_vec();

    render_state.upload_matcap(&bytes, width, height)?;

    Ok(())
}

pub fn set_shading_mode(render_state: &mut RenderState, mode: &str) -> Result<(), ArtemisError> {
    let shading_mode = match mode {
        "matcap" => ShadingMode::Matcap,
        "material" => ShadingMode::Material,
        other => {
            return Err(ArtemisError::InvalidArgument(format!(
                "Unknown shading mode: {other}"
            )));
        }
    };

    render_state.set_shading_mode(shading_mode);

    Ok(())
}

pub fn set_edit_mode(render_state: &mut RenderState, active: bool) {
    render_state.set_edit_mode(active);
}

pub fn render_frame(
    render_state: &mut RenderState,
    viewport_id: u32,
    proj: &Float32Array,
    view: &Float32Array,
) -> Result<(), ArtemisError> {
    if proj.length() != 16 || view.length() != 16 {
        return Err(ArtemisError::InvalidArgument(
            "Invalid matrix length: expected 16".into(),
        ));
    }

    let mut proj_arr = [0f32; 16];
    let mut view_arr = [0f32; 16];
    proj.copy_to(&mut proj_arr);
    view.copy_to(&mut view_arr);

    render_state.render_frame(viewport_id, &proj_arr, &view_arr)?;
    Ok(())
}
