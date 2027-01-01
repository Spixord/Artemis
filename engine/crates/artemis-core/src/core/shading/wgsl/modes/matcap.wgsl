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

@group(0) @binding(0)
var<uniform> camera: Camera;

@group(1) @binding(0)
var<storage, read> objects: SceneObjects;

@group(2) @binding(0)
var<storage, read> models: ModelMatrices;

@group(3) @binding(0)
var matcap_tex: texture_2d<f32>;

@group(3) @binding(1)
var matcap_sampler: sampler;

struct VSIn {
    @location(0) pos: vec3<f32>,
    @location(1) norm: vec3<f32>,
    @location(2) uv: vec2<f32>,
};

struct VSOut {
    @builtin(position) clip_pos: vec4<f32>,
    @location(0) world_pos: vec3<f32>,
    @location(1) uv: vec2<f32>,
};

@vertex
fn vs(
    input: VSIn,
    @builtin(instance_index) instance_idx: u32,
) -> VSOut {
    let object = objects.data[instance_idx];
    let model = models.data[object.transform_index];

    let world_pos =
        model * vec4<f32>(input.pos, 1.0);

    var out: VSOut;

    out.clip_pos =
        camera.proj *
        camera.view *
        world_pos;

    out.world_pos = world_pos.xyz;
    out.uv = input.uv;

    return out;
}

fn shade(surface: SurfaceData) -> vec4<f32> {
    let n = normalize(surface.view_normal);

    let r = reflect(
        vec3<f32>(0.0, 0.0, -1.0),
        n
    );

    let m = max(
        2.0 * sqrt(
            r.x * r.x +
            r.y * r.y +
            (r.z + 1.0) * (r.z + 1.0)
        ),
        1e-5
    );

    let uv = vec2<f32>(
        r.x / m + 0.5,
        r.y / m + 0.5
    );

    var col =
        textureSample(
            matcap_tex,
            matcap_sampler,
            uv
        ).rgb;

    col = pow(
        col,
        vec3<f32>(0.6)
    );

    return vec4<f32>(
        col,
        1.0
    );
}

@fragment
fn fs(
    input: VSOut,
) -> @location(0) vec4<f32> {
    let dpdx_pos =
        dpdx(input.world_pos);

    let dpdy_pos =
        dpdy(input.world_pos);

    let world_normal =
        normalize(
            cross(
                dpdx_pos,
                dpdy_pos
            )
        );

    let view_normal =
        normalize(
            (
                camera.view *
                vec4<f32>(
                    world_normal,
                    0.0
                )
            ).xyz
        );

    var surface: SurfaceData;

    surface.world_normal = world_normal;
    surface.view_normal = view_normal;
    surface.uv = input.uv;
    surface.world_pos = input.world_pos;

    return shade(surface);
}
