pub const PLANE_WGSL: &str = r#"
struct Params {
    width: f32,
    height: f32,
    x_segments: u32,
    y_segments: u32,
};
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read_write> positions: array<f32>;
@group(0) @binding(2) var<storage, read_write> normals: array<f32>;
@group(0) @binding(3) var<storage, read_write> uvs: array<f32>;
@group(0) @binding(4) var<storage, read_write> indices: array<u32>;

// Layout: x_segments * y_segments quads, each with 4 unique vertices.
// vertex_count = num_quads * 4
// index_count  = num_quads * 6
//
// Corner order per quad:
//   0 = (cx,   cy  )   1 = (cx+1, cy  )
//   3 = (cx,   cy+1)   2 = (cx+1, cy+1)

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
    let idx = id.x;
    let nq  = params.x_segments * params.y_segments;
    let vc  = nq * 4u;
    let ic  = nq * 6u;

    if (idx < vc) {
        let face   = idx / 4u;
        let corner = idx % 4u;
        let cx = face % params.x_segments;
        let cy = face / params.x_segments;

        let du = select(0u, 1u, corner == 1u || corner == 2u);
        let dv = select(0u, 1u, corner == 2u || corner == 3u);
        let u  = f32(cx + du) / f32(params.x_segments);
        let v  = f32(cy + dv) / f32(params.y_segments);

        let pi = idx * 3u;
        positions[pi]      = (u - 0.5) * params.width;
        positions[pi + 1u] = (v - 0.5) * params.height;
        positions[pi + 2u] = 0.0;

        normals[pi]      = 0.0;
        normals[pi + 1u] = 0.0;
        normals[pi + 2u] = 1.0;

        let uvi = idx * 2u;
        uvs[uvi]      = u;
        uvs[uvi + 1u] = v;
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
