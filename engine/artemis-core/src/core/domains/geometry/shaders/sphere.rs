pub const SPHERE_WGSL: &str = r#"
struct Params {
    radius: f32,
    u_segments: u32,
    v_segments: u32,
    _pad: u32,
};
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read_write> positions: array<f32>;
@group(0) @binding(2) var<storage, read_write> normals: array<f32>;
@group(0) @binding(3) var<storage, read_write> uvs: array<f32>;
@group(0) @binding(4) var<storage, read_write> indices: array<u32>;

// Layout: u_segments * v_segments quads, each with 4 unique vertices.
// vertex_count = num_quads * 4
// index_count  = num_quads * 6
//
// Corner order per quad:
//   0 = (cx,   cy  )   1 = (cx+1, cy  )
//   3 = (cx,   cy+1)   2 = (cx+1, cy+1)
// Face normal = normalize(cross(p1-p0, p3-p0))  (outward)

fn sphere_dir(u: f32, v: f32) -> vec3<f32> {
    let theta = u * 6.28318530718;
    let phi   = v * 3.14159265359;
    return vec3<f32>(sin(theta) * sin(phi), cos(phi), cos(theta) * sin(phi));
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
    let idx = id.x;
    let nq  = params.u_segments * params.v_segments;
    let vc  = nq * 4u;
    let ic  = nq * 6u;

    if (idx < vc) {
        let face   = idx / 4u;
        let corner = idx % 4u;
        let cx = face % params.u_segments;
        let cy = face / params.u_segments;

        let u0 = f32(cx)      / f32(params.u_segments);
        let u1 = f32(cx + 1u) / f32(params.u_segments);
        let v0 = f32(cy)      / f32(params.v_segments);
        let v1 = f32(cy + 1u) / f32(params.v_segments);

        // Flat face normal from two edges of the quad.
        let p0 = sphere_dir(u0, v0);
        let p1 = sphere_dir(u1, v0);
        let p3 = sphere_dir(u0, v1);
        let n  = normalize(cross(p1 - p0, p3 - p0));

        let du = select(0u, 1u, corner == 1u || corner == 2u);
        let dv = select(0u, 1u, corner == 2u || corner == 3u);
        let u  = f32(cx + du) / f32(params.u_segments);
        let v  = f32(cy + dv) / f32(params.v_segments);
        let pos = sphere_dir(u, v) * params.radius;

        let pi = idx * 3u;
        positions[pi]      = pos.x;
        positions[pi + 1u] = pos.y;
        positions[pi + 2u] = pos.z;

        normals[pi]      = n.x;
        normals[pi + 1u] = n.y;
        normals[pi + 2u] = n.z;

        let uvi = idx * 2u;
        uvs[uvi]      = u;
        uvs[uvi + 1u] = 1.0 - v;
    }

    if (idx < ic) {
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
}
"#;
