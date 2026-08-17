struct Camera {
    view: mat4x4<f32>,
    proj: mat4x4<f32>,
};

struct SceneObject {
    object_id: u32,
    mesh_id: u32,
    transform_index: u32,
    material_index: u32,
};

struct SceneObjects {
    data: array<SceneObject>,
};

struct ModelMatrices {
    data: array<mat4x4<f32>>,
};

@group(1) @binding(0)
var<uniform> camera: Camera;

@group(2) @binding(0)
var<storage, read> objects: SceneObjects;

@group(3) @binding(0)
var<storage, read> models: ModelMatrices;


struct VertexInputs {
    @location(0) i_position: vec3<f32>,
    @location(1) i_normal: vec3<f32>,
    @location(2) i_tangent: vec3<f32>,
};

struct VertexData {
    @builtin(position) clipPosition: vec4<f32>,
    @location(0) normalWorld: vec3<f32>,
    @location(1) tangentWorld: vec3<f32>,
    @location(2) positionWorld: vec3<f32>,
    @location(3) @interpolate(flat) material_index: u32,
};

@vertex
fn vertexMain(
    input: VertexInputs,
    @builtin(instance_index) instanceIndex: u32,
) -> VertexData {
    let object = objects.data[instanceIndex];

    let model = models.data[object.transform_index];

    let worldPosition =
        model *
        vec4<f32>(
            input.i_position,
            1.0
        );

    let normalWorld =
        normalize(
            (
                model *
                vec4<f32>(
                    input.i_normal,
                    0.0
                )
            ).xyz
        );

    let tangentWorld =
        normalize(
            (
                model *
                vec4<f32>(
                    input.i_tangent,
                    0.0
                )
            ).xyz
        );

    var output: VertexData;

    output.clipPosition =
        camera.proj *
        camera.view *
        worldPosition;

    output.normalWorld = normalWorld;
    output.tangentWorld = vec3<f32>(1.0, 0.0, 0.0);
    output.positionWorld = worldPosition.xyz;
    output.material_index = object.material_index;

    return output;
}
