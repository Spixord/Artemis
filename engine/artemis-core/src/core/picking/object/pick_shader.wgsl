struct Camera {
    view : mat4x4<f32>,
    proj : mat4x4<f32>,
};

struct PickObject {
    object_id : u32,
    _pad0 : vec3<u32>,
};

struct ModelMatrices {
    data: array<mat4x4<f32>>,
}

@group(0) @binding(0) var<uniform> camera : Camera;
@group(1) @binding(0) var<uniform> pick_obj : PickObject;
@group(2) @binding(0) var<storage, read> models : ModelMatrices;

// geometry bind group layout from GeometryState
@group(3) @binding(1) var<storage, read> positions : array<f32>;
@group(3) @binding(4) var<storage, read> indices : array<u32>;

struct VSOut {
    @builtin(position) clip : vec4<f32>,
};

@vertex
fn vs(@builtin(vertex_index) vi : u32, @builtin(instance_index) instance_idx: u32) -> VSOut {
    let idx = indices[vi];
    let base = idx * 3u;
    let pos = vec3<f32>(
        positions[base + 0u],
        positions[base + 1u],
        positions[base + 2u],
    );

    var out : VSOut;
    let model = models.data[instance_idx];
    out.clip = camera.proj * camera.view * model * vec4<f32>(pos, 1.0);
    return out;
}

@fragment
fn fs() -> @location(0) u32 {
    return pick_obj.object_id;
}
