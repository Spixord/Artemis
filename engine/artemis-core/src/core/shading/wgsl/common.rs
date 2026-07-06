pub const WGSL_COMMON: &str = r#"
struct Camera {
    view:     mat4x4<f32>,
    proj:     mat4x4<f32>,
}

struct ModelMatrices {
    data: array<mat4x4<f32>>,
};

@group(0) @binding(0) var<uniform> camera: Camera;
@group(1) @binding(0) var<storage, read> models: ModelMatrices;

struct SurfaceData {
    world_normal: vec3<f32>,
    view_normal:  vec3<f32>,
    uv:           vec2<f32>,
    world_pos:    vec3<f32>,
}
"#;

pub const WGSL_VERTEX: &str = r#"
struct VSIn {
    @location(0) pos:  vec3<f32>,
    @location(1) norm: vec3<f32>,
    @location(2) uv:   vec2<f32>,
    @builtin(instance_index) instance_idx: u32,
}

struct VSOut {
    @builtin(position) clip_pos: vec4<f32>,
    @location(0) world_pos: vec3<f32>,
    @location(1) uv: vec2<f32>,
}

@vertex
fn vs(in: VSIn) -> VSOut {
    let model = models.data[in.instance_idx];
    let world_pos = model * vec4<f32>(in.pos, 1.0);

    var out: VSOut;
    out.clip_pos = camera.proj * camera.view * world_pos;
    out.world_pos = world_pos.xyz;
    out.uv = in.uv;
    return out;
}
"#;

pub const WGSL_FRAGMENT_MAIN: &str = r#"
@fragment
fn fs(in: VSOut) -> @location(0) vec4<f32> {
    // Geometric face normal from the triangle itself.
    let dpdx_pos = dpdx(in.world_pos);
    let dpdy_pos = dpdy(in.world_pos);

    var world_normal = normalize(cross(dpdx_pos, dpdy_pos));

    // Convert to view space for matcap lookup.
    let view_normal = normalize((camera.view * vec4<f32>(world_normal, 0.0)).xyz);

    var surface: SurfaceData;
    surface.world_normal = world_normal;
    surface.view_normal = view_normal;
    surface.uv = in.uv;
    surface.world_pos = in.world_pos;

    return shade(surface);
}
"#;
