use crate::core::error::ArtemisError;
use crate::core::nodes::render::error::RenderError;
use crate::state::with_render_state;
use js_sys::{Float32Array, Uint8Array};

pub fn upload_material_shader(
    material_id: u32,
    fragment_wgsl: String,
    manifest_json: String,
) -> Result<(), ArtemisError> {
    with_render_state(|render_state| {
        render_state.upload_material_shader(material_id, &fragment_wgsl, &manifest_json)
    })?;

    Ok(())
}

pub fn update_material_f32(material_id: u32, name: String, value: f32) -> Result<(), ArtemisError> {
    with_render_state(|render_state| {
        render_state.update_material_uniform_f32(material_id, &name, value)
    })?;

    Ok(())
}

pub fn update_material_i32(material_id: u32, name: String, value: i32) -> Result<(), ArtemisError> {
    with_render_state(|render_state| {
        render_state.update_material_uniform_i32(material_id, &name, value)
    })?;

    Ok(())
}

pub fn update_material_u32(material_id: u32, name: String, value: u32) -> Result<(), ArtemisError> {
    with_render_state(|render_state| {
        render_state.update_material_uniform_u32(material_id, &name, value)
    })?;

    Ok(())
}

pub fn update_material_vec3(
    material_id: u32,
    name: String,
    x: f32,
    y: f32,
    z: f32,
) -> Result<(), ArtemisError> {
    with_render_state(|render_state| {
        render_state.update_material_uniform_vec3(material_id, &name, [x, y, z])
    })?;

    Ok(())
}

pub fn update_material_mat4(
    material_id: u32,
    name: String,
    values: Float32Array,
) -> Result<(), ArtemisError> {
    if values.length() != 16 {
        return Err(ArtemisError::InvalidArgument(
            "mat4 requires 16 values".into(),
        ));
    }

    let mut data = [0.0_f32; 16];
    values.copy_to(&mut data);

    with_render_state(|render_state| {
        render_state.update_material_uniform_mat4(material_id, &name, data)
    })?;

    Ok(())
}

pub fn update_material_bytes(
    material_id: u32,
    name: String,
    bytes: Uint8Array,
) -> Result<(), ArtemisError> {
    let data = bytes.to_vec();

    with_render_state(|render_state| {
        render_state.update_material_uniform_bytes(material_id, &name, &data)
    })?;

    Ok(())
}

pub fn update_material_texture_rgba8(
    material_id: u32,
    name: String,
    rgba: Uint8Array,
    width: u32,
    height: u32,
) -> Result<(), ArtemisError> {
    let data = rgba.to_vec();

    with_render_state(|render_state| {
        render_state.update_material_texture_rgba8(material_id, &name, &data, width, height)
    })?;

    Ok(())
}

pub fn update_material_texture_rgba16f(
    material_id: u32,
    name: String,
    data: Uint8Array,
    width: u32,
    height: u32,
) -> Result<(), ArtemisError> {
    let bytes = data.to_vec();

    with_render_state(|render_state| {
        render_state.update_material_texture_rgba16f(material_id, &name, &bytes, width, height)
    })?;

    Ok(())
}

pub fn update_material_light_data(material_id: u32, data: Uint8Array) -> Result<(), ArtemisError> {
    let bytes = data.to_vec();

    with_render_state(|render_state| render_state.update_material_light_data(material_id, &bytes))?;

    Ok(())
}

pub fn update_material_light_count(material_id: u32, count: i32) -> Result<(), ArtemisError> {
    with_render_state(|render_state| render_state.update_material_light_count(material_id, count))?;

    Ok(())
}

pub fn update_material_env_matrix(
    material_id: u32,
    values: Float32Array,
) -> Result<(), ArtemisError> {
    if values.length() != 16 {
        return Err(ArtemisError::InvalidArgument(
            "u_envMatrix requires 16 floats".into(),
        ));
    }

    let mut matrix = [0.0_f32; 16];
    values.copy_to(&mut matrix);

    with_render_state(|render_state| render_state.update_material_env_matrix(material_id, matrix))?;

    Ok(())
}

pub fn update_material_env_intensity(material_id: u32, value: f32) -> Result<(), ArtemisError> {
    with_render_state(|render_state| {
        render_state.update_material_env_intensity(material_id, value)
    })?;

    Ok(())
}

pub fn update_material_env_mips(material_id: u32, value: i32) -> Result<(), ArtemisError> {
    with_render_state(|render_state| render_state.update_material_env_mips(material_id, value))?;

    Ok(())
}

pub fn update_material_env_samples(material_id: u32, value: i32) -> Result<(), ArtemisError> {
    with_render_state(|render_state| render_state.update_material_env_samples(material_id, value))?;

    Ok(())
}

pub fn update_material_refraction_two_sided(
    material_id: u32,
    value: u32,
) -> Result<(), ArtemisError> {
    with_render_state(|render_state| {
        render_state.update_material_refraction_two_sided(material_id, value)
    })?;

    Ok(())
}

pub fn update_material_view_position(
    material_id: u32,
    x: f32,
    y: f32,
    z: f32,
) -> Result<(), ArtemisError> {
    with_render_state(|render_state| {
        render_state.update_material_view_position(material_id, [x, y, z])
    })?;

    Ok(())
}

pub async fn debug_dump_material(material_id: u32) -> Result<(), ArtemisError> {
    let (device, queue, targets) =
        with_render_state(|render_state| render_state.collect_material_debug_targets(material_id))?;

    crate::core::nodes::render::states::shading::materialx::state::debug_dump_material(
        device, queue, targets,
    )
    .await
    .map_err(RenderError::from)?;

    Ok(())
}
