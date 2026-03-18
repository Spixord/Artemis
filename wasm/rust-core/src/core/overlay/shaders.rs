pub const VERTEX_OVERLAY_WGSL: &str = r#"
struct Camera {
    view : mat4x4<f32>,
    proj : mat4x4<f32>,
};
@group(0) @binding(0) var<uniform> camera : Camera;
@group(1) @binding(0) var<storage, read> selection : array<u32>;

struct VOut {
    @builtin(position) pos      : vec4<f32>,
    @location(0)       selected : f32,
};

@vertex
fn vs(
    @builtin(vertex_index) vid : u32,
    @location(0) pos           : vec3<f32>,
) -> VOut {
    let is_sel = vid < arrayLength(&selection) && selection[vid] != 0u;
    var out : VOut;
    out.pos      = camera.proj * camera.view * vec4<f32>(pos, 1.0);
    out.selected = select(0.0, 1.0, is_sel);
    return out;
}

@fragment
fn fs(in : VOut) -> @location(0) vec4<f32> {
    let col = select(vec3<f32>(0.098, 0.098, 0.098), vec3<f32>(1.0, 0.5, 0.0), in.selected > 0.5);
    return vec4<f32>(col, 1.0);
}
"#;

pub const EDGE_OVERLAY_WGSL: &str = r#"
struct Camera {
    view : mat4x4<f32>,
    proj : mat4x4<f32>,
};
@group(0) @binding(0) var<uniform> camera : Camera;
@group(1) @binding(0) var<storage, read> selection : array<u32>;

struct VOut {
    @builtin(position) pos      : vec4<f32>,
    @location(0)       selected : f32,
};

@vertex
fn vs(
    @location(0) pos       : vec3<f32>,
    @location(1) edge_id_f : f32,
) -> VOut {
    let edge_id = u32(edge_id_f);
    let is_sel  = edge_id < arrayLength(&selection) && selection[edge_id] != 0u;
    var out : VOut;
    out.pos      = camera.proj * camera.view * vec4<f32>(pos, 1.0);
    out.selected = select(0.0, 1.0, is_sel);
    return out;
}

@fragment
fn fs(in : VOut) -> @location(0) vec4<f32> {
    let col = select(vec3<f32>(0.098, 0.098, 0.098), vec3<f32>(1.0, 0.5, 0.0), in.selected > 0.5);
    return vec4<f32>(col, 1.0);
}
"#;

pub const FACE_OVERLAY_WGSL: &str = r#"
struct Camera {
    view : mat4x4<f32>,
    proj : mat4x4<f32>,
};
@group(0) @binding(0) var<uniform> camera : Camera;
@group(1) @binding(0) var<storage, read> selection : array<u32>;

struct VOut {
    @builtin(position) pos      : vec4<f32>,
    @location(0)       selected : f32,
};

@vertex
fn vs(
    @location(0) pos       : vec3<f32>,
    @location(1) face_id_f : f32,
) -> VOut {
    let face_id = u32(face_id_f);
    let is_sel  = face_id < arrayLength(&selection) && selection[face_id] != 0u;
    var out : VOut;
    out.pos      = camera.proj * camera.view * vec4<f32>(pos, 1.0);
    out.selected = select(0.0, 1.0, is_sel);
    return out;
}

@fragment
fn fs(in : VOut) -> @location(0) vec4<f32> {
    if in.selected > 0.5 {
        return vec4<f32>(1.0, 0.5, 0.0, 0.45);
    } else {
        return vec4<f32>(0.098, 0.098, 0.098, 0.5);
    }
}
"#;
