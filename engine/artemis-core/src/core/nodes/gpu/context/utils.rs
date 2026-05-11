use glam::{Mat4, Vec3A, Vec4Swizzles};
use js_sys::Array;
use web_sys::{
    GpuExtent3dDict, GpuVertexAttribute, GpuVertexBufferLayout, GpuVertexFormat, GpuVertexStepMode,
};

#[derive(Clone)]
pub struct Aabb {
    pub min: Vec3A,
    pub max: Vec3A,
}

pub(super) fn unproject_ray(ndc_x: f32, ndc_y: f32, inv_view_proj: &Mat4) -> (Vec3A, Vec3A) {
    let get_world_point = |ndc_z: f32| -> Vec3A {
        let pos = *inv_view_proj * glam::Vec4::new(ndc_x, ndc_y, ndc_z, 1.0);
        // Perspective divide and convert to Vec3A
        (pos.xyz() / pos.w).into()
    };

    let near_pt = get_world_point(0.0);
    let far_pt = get_world_point(1.0);
    let direction = (far_pt - near_pt).normalize();

    (near_pt, direction)
}

/// Slab-method AABB ray test. Returns closest positive t or None.
pub(super) fn ray_aabb(origin: Vec3A, dir: Vec3A, aabb: &Aabb) -> Option<f32> {
    let inv = dir.recip(); // component-wise 1/dir

    let t0 = (aabb.min - origin) * inv;
    let t1 = (aabb.max - origin) * inv;

    let t_min = t0.min(t1).max_element(); // enter time
    let t_max = t0.max(t1).min_element(); // exit time

    if t_max >= t_min && t_max >= 0.0 {
        Some(if t_min >= 0.0 { t_min } else { t_max })
    } else {
        None
    }
}

/// Pack view and proj matrices into the 128-byte camera uniform.
pub(super) fn pack_camera_uniform(view: Mat4, proj: Mat4, width: f32, height: f32) -> [u8; 144] {
    let mut buf = [0u8; 144];
    buf[..64].copy_from_slice(bytemuck::bytes_of(&view.to_cols_array()));
    buf[64..128].copy_from_slice(bytemuck::bytes_of(&proj.to_cols_array()));
    buf[128..136].copy_from_slice(bytemuck::bytes_of(&[width, height]));
    buf
}

/// Build a 3-entry vertex buffer layout array (pos/norm/uv) for render pipelines.
pub(super) fn make_vertex_buffer_layouts() -> Array {
    let layouts = Array::new();
    for (loc, stride, fmt) in [
        (0u32, 12f64, GpuVertexFormat::Float32x3),
        (1, 12f64, GpuVertexFormat::Float32x3),
        (2, 8f64, GpuVertexFormat::Float32x2),
    ] {
        let attrs = Array::new();
        attrs.push(&GpuVertexAttribute::new(fmt, 0f64, loc));
        let vbl = GpuVertexBufferLayout::new(stride, &attrs);
        vbl.set_step_mode(GpuVertexStepMode::Vertex);
        layouts.push(&vbl);
    }
    layouts
}

/// Create an Extent3D for a 2-D texture
pub(super) fn extent2d(width: u32, height: u32) -> GpuExtent3dDict {
    let e = GpuExtent3dDict::new(width);
    e.set_height(height);
    e.set_depth_or_array_layers(1);
    e
}
