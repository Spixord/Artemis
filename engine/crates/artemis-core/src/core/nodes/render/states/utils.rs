use glam::Mat4;
use web_sys::{
    GpuExtent3dDict, GpuVertexAttribute, GpuVertexBufferLayout, GpuVertexFormat, GpuVertexStepMode,
};

/// Pack view and proj matrices into the 128-byte camera uniform.
pub(super) fn pack_camera_uniform(view: Mat4, proj: Mat4, width: f32, height: f32) -> [u8; 144] {
    let mut buf = [0u8; 144];
    buf[..64].copy_from_slice(bytemuck::bytes_of(&view.to_cols_array()));
    buf[64..128].copy_from_slice(bytemuck::bytes_of(&proj.to_cols_array()));
    buf[128..136].copy_from_slice(bytemuck::bytes_of(&[width, height]));
    buf
}

/// Build a 3-entry vertex buffer layout array (pos/norm/uv) for render pipelines.
pub(super) fn make_vertex_buffer_layouts() -> Vec<js_sys::JsOption<GpuVertexBufferLayout>> {
    let mut layouts = Vec::new();

    for (loc, stride, fmt) in [
        (0u32, 12u32, GpuVertexFormat::Float32x3),
        (1, 12, GpuVertexFormat::Float32x3),
        (2, 8, GpuVertexFormat::Float32x2),
    ] {
        let attr = [GpuVertexAttribute::new(fmt, 0, loc)];
        let vbl = GpuVertexBufferLayout::new(stride, &attr);
        vbl.set_step_mode(GpuVertexStepMode::Vertex);

        layouts.push(js_sys::JsOption::wrap(vbl));
    }

    layouts
}

pub fn make_materialx_vertex_buffer_layouts() -> Vec<js_sys::JsOption<GpuVertexBufferLayout>> {
    let mut layouts = Vec::with_capacity(3);

    // MaterialX VertexInputs:
    // @location(0) i_position: vec3<f32>
    // @location(1) i_normal:   vec3<f32>
    // @location(2) i_tangent:  vec3<f32>

    for (loc, stride) in [
        (0u32, 12u32), // position
        (1, 12),       // normal
        (2, 12),       // tangent
    ] {
        let attr = [GpuVertexAttribute::new(GpuVertexFormat::Float32x3, 0, loc)];

        let vbl = GpuVertexBufferLayout::new(stride, &attr);
        vbl.set_step_mode(GpuVertexStepMode::Vertex);

        layouts.push(js_sys::JsOption::wrap(vbl));
    }

    layouts
}

/// Create an Extent3D for a 2-D texture
pub(crate) fn extent2d(width: u32, height: u32) -> GpuExtent3dDict {
    let e = GpuExtent3dDict::new(width);
    e.set_height(height);
    e.set_depth_or_array_layers(1);
    e
}
