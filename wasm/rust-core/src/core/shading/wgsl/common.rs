pub const WGSL_COMMON: &str = r#"
struct Camera {
    view:     mat4x4<f32>,
    proj:     mat4x4<f32>,
}
@group(0) @binding(0) var<uniform> camera: Camera;

struct SurfaceData {
    world_normal: vec3<f32>,  // normalized world-space normal
    view_normal:  vec3<f32>,  // normalized view-space normal for matcap
    uv:           vec2<f32>,  // mesh UV coords
    world_pos:    vec3<f32>,  // world-space position for future lighting
}
"#;

pub const WGSL_VERTEX: &str = r#"
struct VSIn {
    @location(0) pos:  vec3<f32>,
    @location(1) norm: vec3<f32>,
    @location(2) uv:   vec2<f32>,
}

struct VSOut {
    @builtin(position) clip_pos:     vec4<f32>,
    @location(0)       world_normal: vec3<f32>,
    @location(1)       view_normal:  vec3<f32>,
    @location(2)       uv:           vec2<f32>,
    @location(3)       world_pos:    vec3<f32>,
}

@vertex
fn vs(in: VSIn) -> VSOut {
    let world_pos   = vec4<f32>(in.pos, 1.0);
    let view_normal = normalize((camera.view * vec4<f32>(in.norm, 0.0)).xyz);

    var out: VSOut;
    out.clip_pos     = camera.proj * camera.view * world_pos;
    out.world_normal = in.norm;
    out.view_normal  = view_normal;
    out.uv           = in.uv;
    out.world_pos    = in.pos;
    return out;
}
"#;

pub const WGSL_FRAGMENT_MAIN: &str = r#"
@fragment
fn fs(in: VSOut) -> @location(0) vec4<f32> {
    var surface: SurfaceData;
    surface.world_normal = normalize(in.world_normal);
    surface.view_normal  = normalize(in.view_normal);
    surface.uv           = in.uv;
    surface.world_pos    = in.world_pos;
    return shade(surface);
}
"#;
