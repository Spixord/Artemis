pub const VERTEX_PICK_WGSL: &str = r#"
struct Camera {
    view : mat4x4<f32>,
    proj : mat4x4<f32>,
};
@group(0) @binding(0) var<uniform>       camera    : Camera;
@group(1) @binding(0) var<storage, read> _sel      : array<u32>; // unused in pick
@group(2) @binding(0) var<storage, read> positions : array<f32>;
@group(2) @binding(1) var<storage, read> _unused   : array<u32>;
@group(2) @binding(2) var<storage, read> _unused2  : array<u32>;
 
// Must match the visual overlay: POINT_RADIUS billboard quads.
const POINT_RADIUS : f32 = 4.0; // slightly larger so thin vertices are still hittable
 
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
    let offset = quad_offset(corner_idx) * POINT_RADIUS / clip.w;
 
    var out : VOut;
    out.pos = vec4<f32>(clip.xy + offset, clip.zw);
    out.uv  = quad_offset(corner_idx);
    out.id  = point_idx + 1u;
    return out;
}
 
@fragment
fn fs(in : VOut) -> @location(0) u32 {
    // Discard outside the circle — same mask as visual shader.
    if dot(in.uv, in.uv) > 1.0 { discard; }
    return in.id;
}
"#;

pub const EDGE_PICK_WGSL: &str = r#"
struct Camera {
    view : mat4x4<f32>,
    proj : mat4x4<f32>,
};
@group(0) @binding(0) var<uniform>       camera     : Camera;
@group(1) @binding(0) var<storage, read> _sel       : array<u32>; // unused in pick
@group(2) @binding(0) var<storage, read> positions  : array<f32>;
@group(2) @binding(1) var<storage, read> edge_pairs : array<u32>;
@group(2) @binding(2) var<storage, read> _unused    : array<u32>;

// Half-width of the pick quad in the same screen-space units as POINT_RADIUS in
// the vertex pick shader. 4.0 gives a comfortable click radius around each edge.
const EDGE_HALF_WIDTH : f32 = 4.0;

// Each edge is rendered as a screen-space quad (2 triangles, 6 vertices).
//
// Corner layout – endpoint A is the "from" vertex, B is the "to" vertex.
// The quad spans the edge with EDGE_HALF_WIDTH on each side perpendicular to it.
//
//  corner  endpoint  perp_sign
//    0        A         -1        \  tri 0
//    1        B         -1         |
//    2        A         +1        /
//    3        A         +1        \  tri 1
//    4        B         -1         |
//    5        B         +1        /

struct VOut {
    @builtin(position) pos : vec4<f32>,
    @location(0) @interpolate(flat) id : u32,
};

@vertex
fn vs(@builtin(vertex_index) inv : u32) -> VOut {
    let edge_id = inv / 6u;
    let corner  = inv % 6u;

    // Determine which endpoint (A or B) and which side (-1 or +1).
    let is_b      = corner == 1u || corner == 4u || corner == 5u;
    let pos_side  = select(-1.0, 1.0, corner == 2u || corner == 3u || corner == 5u);

    let vi_a = edge_pairs[edge_id * 2u];
    let vi_b = edge_pairs[edge_id * 2u + 1u];
    let vi   = select(vi_a, vi_b, is_b);

    // Project this corner's endpoint.
    let b     = vi * 3u;
    let world = vec3<f32>(positions[b], positions[b + 1u], positions[b + 2u]);
    let clip  = camera.proj * camera.view * vec4<f32>(world, 1.0);

    // Project the OTHER endpoint so we can compute the edge direction in NDC.
    let vi_other    = select(vi_b, vi_a, is_b);
    let bo          = vi_other * 3u;
    let world_other = vec3<f32>(positions[bo], positions[bo + 1u], positions[bo + 2u]);
    let clip_other  = camera.proj * camera.view * vec4<f32>(world_other, 1.0);

    // NDC of both endpoints (perspective divide).
    let ndc_this  = clip.xy  / clip.w;
    let ndc_other = clip_other.xy / clip_other.w;

    // Screen-space edge direction (from this endpoint toward the other).
    var dir = ndc_other - ndc_this;
    let dlen = length(dir);
    if dlen < 0.0001 {
        dir = vec2<f32>(1.0, 0.0);
    } else {
        dir = dir / dlen;
    }

    // Perpendicular (rotated 90° CCW).
    let perp = vec2<f32>(-dir.y, dir.x);

    // Expand in clip space – same formula used by the vertex pick billboard so
    // the pick radius is consistent regardless of camera distance.
    let offset = perp * pos_side * EDGE_HALF_WIDTH / clip.w;

    var out : VOut;
    out.pos = vec4<f32>(clip.xy + offset, clip.zw);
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
