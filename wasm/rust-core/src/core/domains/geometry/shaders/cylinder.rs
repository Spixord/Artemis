pub const CYLINDER_WGSL: &str = r#"
struct Params {
    top_radius: f32,
    bottom_radius: f32,
    height: f32,
    segments: u32,
};
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read_write> positions: array<f32>;
@group(0) @binding(2) var<storage, read_write> normals: array<f32>;
@group(0) @binding(3) var<storage, read_write> uvs: array<f32>;
@group(0) @binding(4) var<storage, read_write> indices: array<u32>;

// Buffer layout (segs = params.segments):
//
// Vertices:
//   [0 .. segs*4)          side quads:      segs quads × 4 vertices
//   [segs*4 .. segs*7)     bottom cap tris: segs tris  × 3 vertices
//   [segs*7 .. segs*10)    top cap tris:    segs tris  × 3 vertices
//
// Indices:
//   [0 .. segs*6)          side quads
//   [segs*6 .. segs*9)     bottom cap tris
//   [segs*9 .. segs*12)    top cap tris
//
// Side quad i corner order:
//   0 = bottom[i]    1 = bottom[i+1]
//   3 = top[i]       2 = top[i+1]
// Face normal = normalize(cross(p1-p0, p3-p0))  (outward)
//
// Bottom cap tri i: center, rim[i+1], rim[i]   → normal (0,0,-1)
// Top    cap tri i: center, rim[i],   rim[i+1] → normal (0,0,+1)

fn ring_pos(i: u32, radius: f32, z: f32) -> vec3<f32> {
    let a = f32(i) / f32(params.segments) * 6.28318530718;
    return vec3<f32>(cos(a) * radius, sin(a) * radius, z);
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
    let idx  = id.x;
    let segs = params.segments;
    let hz   = params.height * 0.5;

    let side_vc    = segs * 4u;
    let cap_vc     = segs * 3u;  // per cap
    let bot_base_v = side_vc;
    let top_base_v = side_vc + cap_vc;
    let total_vc   = segs * 10u;

    let side_ic    = segs * 6u;
    let cap_ic     = segs * 3u;  // per cap
    let bot_base_i = side_ic;
    let top_base_i = side_ic + cap_ic;
    let total_ic   = segs * 12u;

    // Side quad vertices
    if (idx < side_vc) {
        let face   = idx / 4u;
        let corner = idx % 4u;

        let is_top  = corner == 2u || corner == 3u;
        let is_next = corner == 1u || corner == 2u;
        let seg_i   = face + select(0u, 1u, is_next);
        let radius  = select(params.bottom_radius, params.top_radius, is_top);
        let z       = select(-hz, hz, is_top);
        let pos     = ring_pos(seg_i, radius, z);

        let p0 = ring_pos(face,      params.bottom_radius, -hz);
        let p1 = ring_pos(face + 1u, params.bottom_radius, -hz);
        let p3 = ring_pos(face,      params.top_radius,     hz);
        let n  = normalize(cross(p1 - p0, p3 - p0));

        let pi = idx * 3u;
        positions[pi]      = pos.x;
        positions[pi + 1u] = pos.y;
        positions[pi + 2u] = pos.z;

        normals[pi]      = n.x;
        normals[pi + 1u] = n.y;
        normals[pi + 2u] = n.z;

        let uvi = idx * 2u;
        uvs[uvi]      = f32(face + select(0u, 1u, is_next)) / f32(segs);
        uvs[uvi + 1u] = select(0.0, 1.0, is_top);
    }

    // Bottom cap vertices
    if (idx >= bot_base_v && idx < bot_base_v + cap_vc) {
        let local  = idx - bot_base_v;
        let face   = local / 3u;
        let corner = local % 3u;
        let pi  = idx * 3u;
        let uvi = idx * 2u;

        if (corner == 0u) {
            positions[pi] = 0.0; positions[pi + 1u] = 0.0; positions[pi + 2u] = -hz;
            uvs[uvi] = 0.5; uvs[uvi + 1u] = 0.5;
        } else {
            // corner 1 → rim[face+1], corner 2 → rim[face]  (CCW from below)
            let ri = select(face, face + 1u, corner == 1u);
            let a  = f32(ri) / f32(segs) * 6.28318530718;
            let r  = params.bottom_radius;
            positions[pi]      = cos(a) * r;
            positions[pi + 1u] = sin(a) * r;
            positions[pi + 2u] = -hz;
            uvs[uvi]      = cos(a) * 0.5 + 0.5;
            uvs[uvi + 1u] = sin(a) * 0.5 + 0.5;
        }
        normals[pi] = 0.0; normals[pi + 1u] = 0.0; normals[pi + 2u] = -1.0;
    }

    // Top cap vertices
    if (idx >= top_base_v && idx < top_base_v + cap_vc) {
        let local  = idx - top_base_v;
        let face   = local / 3u;
        let corner = local % 3u;
        let pi  = idx * 3u;
        let uvi = idx * 2u;

        if (corner == 0u) {
            positions[pi] = 0.0; positions[pi + 1u] = 0.0; positions[pi + 2u] = hz;
            uvs[uvi] = 0.5; uvs[uvi + 1u] = 0.5;
        } else {
            // corner 1 → rim[face], corner 2 → rim[face+1]  (CCW from above)
            let ri = select(face + 1u, face, corner == 1u);
            let a  = f32(ri) / f32(segs) * 6.28318530718;
            let r  = params.top_radius;
            positions[pi]      = cos(a) * r;
            positions[pi + 1u] = sin(a) * r;
            positions[pi + 2u] = hz;
            uvs[uvi]      = cos(a) * 0.5 + 0.5;
            uvs[uvi + 1u] = sin(a) * 0.5 + 0.5;
        }
        normals[pi] = 0.0; normals[pi + 1u] = 0.0; normals[pi + 2u] = 1.0;
    }

    // Side quad indices
    if (idx < side_ic) {
        let face = idx / 6u;
        let t    = idx % 6u;
        let base = face * 4u;
        var off: u32;
        if      (t == 0u || t == 3u) { off = 0u; }
        else if (t == 1u)            { off = 1u; }
        else if (t == 2u || t == 4u) { off = 2u; }
        else                         { off = 3u; }
        indices[idx] = base + off;
    }

    // Bottom cap indices
    if (idx >= bot_base_i && idx < bot_base_i + cap_ic) {
        let local = idx - bot_base_i;
        let tri   = local / 3u;
        let t     = local % 3u;
        indices[idx] = bot_base_v + tri * 3u + t;
    }

    // Top cap indices
    if (idx >= top_base_i && idx < total_ic) {
        let local = idx - top_base_i;
        let tri   = local / 3u;
        let t     = local % 3u;
        indices[idx] = top_base_v + tri * 3u + t;
    }
}
"#;
