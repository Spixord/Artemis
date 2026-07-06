struct Camera {
    view: mat4x4<f32>,
    proj: mat4x4<f32>,
}

struct ModelMatrices {
    data: array<mat4x4<f32>>,
};

@group(0) @binding(0) var<uniform> camera: Camera;
@group(1) @binding(0) var<storage, read> models: ModelMatrices;

struct VSIn {
    @location(0) pos: vec3<f32>,
    @location(1) norm: vec3<f32>,
    @location(2) uv: vec2<f32>,
}

struct VSOut {
    @builtin(position) clip: vec4<f32>,
}

@vertex
fn vs(in: VSIn, @builtin(instance_index) instance_idx: u32) -> VSOut {
    var out: VSOut;
    let model = models.data[instance_idx];
    let world = model * vec4<f32>(in.pos, 1.0);
    out.clip = camera.proj * camera.view * world;
    return out;
}

@fragment
fn fs() -> @location(0) vec4<f32> {
    return vec4<f32>(1.0, 0.0, 0.0, 1.0);
}
