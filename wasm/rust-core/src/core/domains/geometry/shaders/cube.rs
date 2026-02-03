pub const GENERATE_CUBE_WGSL: &str = r"
struct Params { size: f32; };
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read_write> positions: array<f32>;
@group(0) @binding(2) var<storage, read_write> normals: array<f32>;
@group(0) @binding(3) var<storage, read_write> uvs: array<f32>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
    let idx = id.x;
    if (idx >= 24u) { return; }

    let s = params.size * 0.5;

    var corners = array<u32, 24>(
        4u, 5u, 6u, 7u,
        1u, 0u, 3u, 2u,
        0u, 4u, 7u, 3u,
        5u, 1u, 2u, 6u,
        3u, 7u, 6u, 2u,
        0u, 1u, 5u, 4u
    );

    let face_idx = idx / 4u;
    let corner_idx = corners[idx];

    let x = select(-s, s, (corner_idx & 1u) != 0u);
    let y = select(-s, s, (corner_idx & 2u) != 0u);
    let z = select(-s, s, (corner_idx & 4u) != 0u);

    var nx = 0.0; var ny = 0.0; var nz = 0.0;
    if (face_idx == 0u) { nz = 1.0; }      // Front
    else if (face_idx == 1u) { nz = -1.0; } // Back
    else if (face_idx == 2u) { nx = -1.0; } // Left
    else if (face_idx == 3u) { nx = 1.0; }  // Right
    else if (face_idx == 4u) { ny = 1.0; }  // Top
    else { ny = -1.0; }                     // Bottom

    let sub_idx = idx % 4u;
    var u = 0.0; var v = 0.0;
    if (sub_idx == 0u) { u = 0.0; v = 0.0; }
    else if (sub_idx == 1u) { u = 1.0; v = 0.0; }
    else if (sub_idx == 2u) { u = 1.0; v = 1.0; }
    else { u = 0.0; v = 1.0; }

    let pos_base = idx * 3u;
    positions[pos_base + 0u] = x;
    positions[pos_base + 1u] = y;
    positions[pos_base + 2u] = z;

    normals[pos_base + 0u] = nx;
    normals[pos_base + 1u] = ny;
    normals[pos_base + 2u] = nz;

    let uv_base = idx * 2u;
    uvs[uv_base + 0u] = u;
    uvs[uv_base + 1u] = v;
}
";
