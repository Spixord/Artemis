pub const CUBE_WGSL: &str = r"
struct Params { size: f32, };
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read_write> positions: array<f32>;
@group(0) @binding(2) var<storage, read_write> normals: array<f32>;
@group(0) @binding(3) var<storage, read_write> uvs: array<f32>;
@group(0) @binding(4) var<storage, read_write> indices: array<u32>;

var<private> POS: array<f32, 72> = array<f32, 72>(
    // Face 0: Front (+Z), normal (0,0,1)
    -1.0, -1.0,  1.0,
     1.0, -1.0,  1.0,
     1.0,  1.0,  1.0,
    -1.0,  1.0,  1.0,
    // Face 1: Back (-Z), normal (0,0,-1)
     1.0, -1.0, -1.0,
    -1.0, -1.0, -1.0,
    -1.0,  1.0, -1.0,
     1.0,  1.0, -1.0,
    // Face 2: Left (-X), normal (-1,0,0)
    -1.0, -1.0, -1.0,
    -1.0, -1.0,  1.0,
    -1.0,  1.0,  1.0,
    -1.0,  1.0, -1.0,
    // Face 3: Right (+X), normal (1,0,0)
     1.0, -1.0,  1.0,
     1.0, -1.0, -1.0,
     1.0,  1.0, -1.0,
     1.0,  1.0,  1.0,
    // Face 4: Top (+Y), normal (0,1,0)
    -1.0,  1.0,  1.0,
     1.0,  1.0,  1.0,
     1.0,  1.0, -1.0,
    -1.0,  1.0, -1.0,
    // Face 5: Bottom (-Y), normal (0,-1,0)
    -1.0, -1.0, -1.0,
     1.0, -1.0, -1.0,
     1.0, -1.0,  1.0,
    -1.0, -1.0,  1.0,
);

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
    let idx = id.x;

    if (idx < 24u) {
        let s = params.size * 0.5;
        let face_idx = idx / 4u;
        let sub_idx = idx % 4u;

        let pos_base = idx * 3u;
        positions[pos_base]     = POS[pos_base]     * s;
        positions[pos_base + 1] = POS[pos_base + 1] * s;
        positions[pos_base + 2] = POS[pos_base + 2] * s;

        var nx = 0.0; var ny = 0.0; var nz = 0.0;
        if      (face_idx == 0u) { nz =  1.0; }
        else if (face_idx == 1u) { nz = -1.0; }
        else if (face_idx == 2u) { nx = -1.0; }
        else if (face_idx == 3u) { nx =  1.0; }
        else if (face_idx == 4u) { ny =  1.0; }
        else                     { ny = -1.0; }

        normals[pos_base]     = nx;
        normals[pos_base + 1] = ny;
        normals[pos_base + 2] = nz;

        let uv_base = idx * 2u;
        uvs[uv_base]     = select(0.0, 1.0, sub_idx == 1u || sub_idx == 2u);
        uvs[uv_base + 1] = select(0.0, 1.0, sub_idx == 2u || sub_idx == 3u);
    }

    if (idx < 36u) {
        let face = idx / 6u;
        let tri_vert = idx % 6u;
        let base_vertex = face * 4u;

        var vert_offset: u32;
        if      (tri_vert == 0u || tri_vert == 3u) { vert_offset = 0u; }
        else if (tri_vert == 1u)                   { vert_offset = 1u; }
        else if (tri_vert == 2u || tri_vert == 4u) { vert_offset = 2u; }
        else                                        { vert_offset = 3u; }

        indices[idx] = base_vertex + vert_offset;
    }
}
";
