use crate::core::error::ArtemisError;
use crate::core::shading::shading::ShadingMode;
use crate::state::{EXECUTION_STATE, RENDER_STATE, with_render_state};
use artemis_shared::handles::MeshHandle;
use js_sys::{Float32Array, Uint8Array};
use wasm_bindgen::prelude::wasm_bindgen;
use web_sys::GpuBuffer;

#[wasm_bindgen]
extern "C" {
    #[wasm_bindgen(js_name = request_mesh_buffers)]
    fn request_mesh_buffers(mesh_handle: u32, vertex_count: u32, index_count: u32);
}

pub fn set_mesh_buffers(
    handle: u32,
    pos: GpuBuffer,
    norm: GpuBuffer,
    uv: GpuBuffer,
    tangent: GpuBuffer,
    index: GpuBuffer,
    vertex_count: u32,
    index_count: u32,
) {
    RENDER_STATE.with(|ctx| {
        if let Some(gpu) = ctx.borrow_mut().as_mut() {
            gpu.set_mesh_buffers(
                MeshHandle(handle),
                pos,
                norm,
                uv,
                tangent,
                index,
                vertex_count,
                index_count,
            );
        } else {
            web_sys::console::error_1(&"GPU_CONTEXT missing in set_mesh_buffers".into());
        }
    });
}

pub fn upload_matcap(rgba: &Uint8Array, width: u32, height: u32) -> Result<(), ArtemisError> {
    let bytes = rgba.to_vec();

    with_render_state(|gpu| gpu.upload_matcap(&bytes, width, height))?;

    Ok(())
}

pub fn set_shading_mode(mode: &str) -> Result<(), ArtemisError> {
    let shading_mode = match mode {
        "matcap" => ShadingMode::Matcap,
        "material" => ShadingMode::Material,
        other => {
            return Err(ArtemisError::InvalidArgument(format!(
                "Unknown shading mode: {other}"
            )));
        }
    };

    with_render_state(|gpu| {
        gpu.set_shading_mode(shading_mode);
        Ok(())
    })?;

    Ok(())
}

pub fn set_edit_mode(active: bool) {
    RENDER_STATE.with(|g| {
        if let Some(gpu) = g.borrow_mut().as_mut() {
            gpu.set_edit_mode(active);
        }
    });
}

pub fn render_frame(
    viewport_id: u32,
    proj: &Float32Array,
    view: &Float32Array,
) -> Result<(), ArtemisError> {
    let mut proj_arr = [0f32; 16];
    let mut view_arr = [0f32; 16];

    if proj.length() != 16 || view.length() != 16 {
        return Err(ArtemisError::InvalidArgument(
            "Invalid matrix length: expected 16".into(),
        ));
    }

    proj.copy_to(&mut proj_arr);
    view.copy_to(&mut view_arr);

    let revision = EXECUTION_STATE.with(|state| {
        state
            .borrow()
            .runtime()
            .borrow()
            .scene_entities()
            .render_revision()
    });

    // Rebuild only when the GPU copy is stale.
    let stale = with_render_state(|gpu| Ok(!gpu.scene_is_current(revision))).unwrap_or(false);

    let scene = stale.then(|| {
        EXECUTION_STATE.with(|state| {
            let state_ref = state.borrow();
            let rt = state_ref.runtime();
            rt.borrow()
                .scene_entities()
                .build_scene_snapshot(state_ref.resources().mesh_pool())
        })
    });

    with_render_state(|gpu| {
        if let Some(scene) = scene {
            gpu.sync_scene(scene, revision)?;
        }
        gpu.render_frame(viewport_id, &proj_arr, &view_arr)
    })?;

    Ok(())
}
