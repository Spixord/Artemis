pub const FORWARD_WGSL: &str = r#"
struct Camera {
    view: mat4x4<f32>,
    proj: mat4x4<f32>,
}
@group(0) @binding(0) var<uniform> camera: Camera;

struct VSOut {
    @builtin(position) position: vec4<f32>,
    @location(0) v_normal: vec3<f32>,
    @location(1) v_uv: vec2<f32>,
}

@vertex
fn vs(
    @location(0) pos: vec3<f32>,
    @location(1) norm: vec3<f32>,
    @location(2) uv: vec2<f32>,
) -> VSOut {
    var out: VSOut;
    out.position = camera.proj * camera.view * vec4<f32>(pos, 1.0);
    out.v_normal = norm;
    out.v_uv = uv;
    return out;
}

@fragment
fn fs(in: VSOut) -> @location(0) vec4<f32> {
    let n = normalize(in.v_normal);
    let col = n * 0.5 + vec3<f32>(0.5);
    return vec4<f32>(col, 1.0);
}
"#;
