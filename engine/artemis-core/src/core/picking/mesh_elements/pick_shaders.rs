pub const VERTEX_PICK_WGSL: &str = r#"
struct Camera {
    view : mat4x4<f32>,
    proj : mat4x4<f32>,
    viewport_size : vec2<f32>,
    _pad : vec2<f32>,
};
@group(0) @binding(0) var<uniform>       camera    : Camera;
@group(1) @binding(0) var<storage, read> _sel      : array<u32>;
@group(2) @binding(0) var<storage, read> positions : array<f32>;
@group(2) @binding(1) var<storage, read> _unused   : array<u32>;
@group(2) @binding(2) var<storage, read> _unused2  : array<u32>;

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
fn vs(@builtin(vertex_index) inv : u32) -> VOut {
    let point_idx  = inv / 6u;
    let corner_idx = inv % 6u;

    let b     = point_idx * 3u;
    let world = vec3<f32>(positions[b], positions[b + 1u], positions[b + 2u]);

    let clip   = camera.proj * camera.view * vec4<f32>(world, 1.0);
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
"#;

pub const EDGE_PICK_WGSL: &str = r#"
struct Camera {
    view : mat4x4<f32>,
    proj : mat4x4<f32>,
    viewport_size : vec2<f32>,
    _pad : vec2<f32>,
};

@group(0) @binding(0) var<uniform>       camera     : Camera;
@group(1) @binding(0) var<storage, read> _sel       : array<u32>;
@group(2) @binding(0) var<storage, read> positions  : array<f32>;
@group(2) @binding(1) var<storage, read> edge_pairs : array<u32>;
@group(2) @binding(2) var<storage, read> _unused    : array<u32>;

const EDGE_HALF_WIDTH_PX : f32 = 4.0;

struct VOut {
    @builtin(position) pos : vec4<f32>,
    @location(0) @interpolate(flat) id : u32,
};

@vertex
fn vs(@builtin(vertex_index) inv : u32) -> VOut {
    let edge_id  = inv / 6u;
    let corner   = inv % 6u;

    let is_b     = corner == 1u || corner == 4u || corner == 5u;
    let pos_side = select(-1.0, 1.0, corner == 2u || corner == 3u || corner == 5u);

    // Fetch A and B explicitly and consistently for all 6 vertices
    let vi_a = edge_pairs[edge_id * 2u];
    let vi_b = edge_pairs[edge_id * 2u + 1u];

    let b_a   = vi_a * 3u;
    let pos_a = vec3<f32>(positions[b_a], positions[b_a + 1u], positions[b_a + 2u]);
    let clip_a = camera.proj * camera.view * vec4<f32>(pos_a, 1.0);

    let b_b   = vi_b * 3u;
    let pos_b = vec3<f32>(positions[b_b], positions[b_b + 1u], positions[b_b + 2u]);
    let clip_b = camera.proj * camera.view * vec4<f32>(pos_b, 1.0);

    let ndc_a = clip_a.xy / clip_a.w;
    let ndc_b = clip_b.xy / clip_b.w;

    let px_a = ndc_a * camera.viewport_size * 0.5;
    let px_b = ndc_b * camera.viewport_size * 0.5;

    // Direction is ALWAYS A -> B. No flipping.
    var dir_px = px_b - px_a;
    let dlen = length(dir_px);
    if dlen < 0.0001 {
        dir_px = vec2<f32>(1.0, 0.0);
    } else {
        dir_px = dir_px / dlen;
    }

    let perp_px = vec2<f32>(-dir_px.y, dir_px.x);
    let offset_ndc = perp_px * pos_side * (EDGE_HALF_WIDTH_PX * 2.0 / camera.viewport_size);

    // Select the correct base position for this specific vertex
    let clip = select(clip_a, clip_b, is_b);

    var out : VOut;
    out.pos = vec4<f32>(clip.xy + offset_ndc * clip.w, clip.zw);
    out.id  = edge_id + 1u;
    return out;
}

@fragment
fn fs(in : VOut) -> @location(0) u32 {
    return in.id;
}
"#;

pub const FACE_PICK_WGSL: &str = r#"
struct Camera {
    view : mat4x4<f32>,
    proj : mat4x4<f32>,
};
@group(0) @binding(0) var<uniform>       camera       : Camera;
@group(1) @binding(0) var<storage, read> _sel         : array<u32>; // unused in pick
@group(2) @binding(0) var<storage, read> positions    : array<f32>;
@group(2) @binding(1) var<storage, read> face_indices : array<u32>;
@group(2) @binding(2) var<storage, read> face_ids     : array<u32>;

struct VOut {
    @builtin(position) pos : vec4<f32>,
    @location(0) @interpolate(flat) id : u32,
};

@vertex
fn vs(@builtin(vertex_index) inv : u32) -> VOut {
    let vi      = face_indices[inv];
    let b       = vi * 3u;
    let world   = vec3<f32>(positions[b], positions[b + 1u], positions[b + 2u]);

    let tri_idx = inv / 3u;
    let face_id = face_ids[tri_idx];

    var out : VOut;
    out.pos = camera.proj * camera.view * vec4<f32>(world, 1.0);
    out.id  = face_id + 1u;
    return out;
}

@fragment
fn fs(in : VOut) -> @location(0) u32 {
    return in.id;
}
"#;
