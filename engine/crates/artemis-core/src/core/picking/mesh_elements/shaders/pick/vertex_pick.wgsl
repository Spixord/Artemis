struct Camera {
    view : mat4x4<f32>,
    proj : mat4x4<f32>,
    viewport_size : vec2<f32>,
    _pad : vec2<f32>,
};

struct ModelMatrices {
    data: array<mat4x4<f32>>,
}

@group(0) @binding(0) var<uniform>       camera    : Camera;
@group(1) @binding(0) var<storage, read> models : ModelMatrices;
@group(2) @binding(0) var<storage, read> _sel      : array<u32>;
@group(3) @binding(0) var<storage, read> positions : array<f32>;
@group(3) @binding(1) var<storage, read> _unused   : array<u32>;
@group(3) @binding(2) var<storage, read> _unused2  : array<u32>;

const POINT_RADIUS_PX : f32 = 6.0;

fn quad_offset(corner: u32) -> vec2<f32> {
    switch corner {
        case 0u: { return vec2<f32>(-1.0, -1.0); }
        case 1u: { return vec2<f32>( 1.0, -1.0); }
        case 2u: { return vec2<f32>(-1.0,  1.0); }
        case 3u: { return vec2<f32>(-1.0,  1.0); }
        case 4u: { return vec2<f32>( 1.0, -1.0); }
        default: { return vec2<f32>( 1.0,  1.0); }
    }
}

struct VOut {
    @builtin(position) pos      : vec4<f32>,
    @location(0)       uv       : vec2<f32>,
    @location(1) @interpolate(flat) id : u32,
};

@vertex
fn vs(@builtin(vertex_index) inv : u32,  @builtin(instance_index) instance_idx: u32) -> VOut {
    let model = models.data[instance_idx];

    let point_idx  = inv / 6u;
    let corner_idx = inv % 6u;

    let b = point_idx * 3u;
    let local = vec3<f32>(positions[b], positions[b + 1u], positions[b + 2u]);

    let world = (model * vec4<f32>(local, 1.0)).xyz;
    let clip  = camera.proj * camera.view * vec4<f32>(world, 1.0);

    let corner = quad_offset(corner_idx);
    let offset_ndc = corner * (POINT_RADIUS_PX * 2.0 / camera.viewport_size);

    var out : VOut;
    out.pos = vec4<f32>(clip.xy + offset_ndc * clip.w, clip.z, clip.w);
    out.uv  = corner;
    out.id  = point_idx + 1u;
    return out;
}

@fragment
fn fs(in : VOut) -> @location(0) u32 {
    if dot(in.uv, in.uv) > 1.0 { discard; }
    return in.id;
}
