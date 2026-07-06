struct Camera {
    view : mat4x4<f32>,
    proj : mat4x4<f32>,
};

struct ModelMatrices {
    data: array<mat4x4<f32>>,
};

@group(0) @binding(0) var<uniform> camera : Camera;
@group(1) @binding(0) var<storage, read> models : ModelMatrices;
@group(2) @binding(0) var<storage, read> selection : array<u32>;
@group(3) @binding(0) var<storage, read> positions : array<f32>;
@group(3) @binding(1) var<storage, read> face_indices : array<u32>;
@group(3) @binding(2) var<storage, read> face_ids : array<u32>;

struct VOut {
    @builtin(position) pos      : vec4<f32>,
    @location(0)       selected : f32,
};

@vertex
fn vs(@builtin(vertex_index) inv : u32, @builtin(instance_index) instance_idx: u32) -> VOut {
    let model = models.data[instance_idx];

    let vi = face_indices[inv];
    let b  = vi * 3u;

    let local = vec3<f32>(positions[b], positions[b + 1u], positions[b + 2u]);
    let world = (model * vec4<f32>(local, 1.0)).xyz;

    let tri_idx = inv / 3u;
    let face_id  = face_ids[tri_idx];
    let is_sel   = face_id < arrayLength(&selection) && selection[face_id] != 0u;

    var out : VOut;
    out.pos = camera.proj * camera.view * vec4<f32>(world, 1.0);
    out.selected = select(0.0, 1.0, is_sel);
    return out;
}

@fragment
fn fs(in : VOut) -> @location(0) vec4<f32> {
    if in.selected > 0.5 {
        return vec4<f32>(0.4, 0.631, 1.0, 0.75);
    }
    return vec4<f32>(0.0, 0.0, 0.0, 0.0);
}
