struct Camera {
    view : mat4x4<f32>,
    proj : mat4x4<f32>,
};

struct SceneObject {
    object_id : u32,
    mesh_id : u32,
    transform_index : u32,
    _pad0 : u32,
};

struct SceneObjects {
    data : array<SceneObject>,
};

struct ModelMatrices {
    data : array<mat4x4<f32>>,
};

@group(0) @binding(0) var<uniform> camera : Camera;
@group(1) @binding(0) var<storage, read> objects : SceneObjects;
@group(2) @binding(0) var<storage, read> models : ModelMatrices;

struct VSIn {
    @location(0) position : vec3<f32>,
};

struct VSOut {
    @builtin(position) clip : vec4<f32>,
    @location(0) @interpolate(flat) object_id : u32,
};

@vertex
fn vs(input : VSIn, @builtin(instance_index) instance_idx : u32) -> VSOut {
    let obj = objects.data[instance_idx];
    let model = models.data[obj.transform_index];

    var out : VSOut;
    out.clip = camera.proj * camera.view * model * vec4<f32>(input.position, 1.0);
    out.object_id = obj.object_id;
    return out;
}

@fragment
fn fs(input : VSOut) -> @location(0) u32 {
    return input.object_id;
}
