pub const CUBE_WGSL: &str = r"
struct Params { size: f32, };
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read_write> positions: array<f32>;
@group(0) @binding(2) var<storage, read_write> normals: array<f32>;
@group(0) @binding(3) var<storage, read_write> uvs: array<f32>;
@group(0) @binding(4) var<storage, read_write> indices: array<u32>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
    let idx = id.x;

    if (idx < 24u) {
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

    // Generate indices (36 indices for 12 triangles)
    // Each face = 2 triangles = 6 indices
    if (idx < 36u) {
        let face = idx / 6u;           // Which face (0-5)
        let tri_vert = idx % 6u;       // Which vertex in the face's triangles (0-5)
        let base_vertex = face * 4u;   // Starting vertex for this face

        // Triangulate quad: vertices are laid out as 0,1,2,3 per face
        // Triangle 1: 0,1,2  Triangle 2: 0,2,3
        var vert_offset: u32;
        if (tri_vert == 0u || tri_vert == 3u) { vert_offset = 0u; }  // vertex 0
        else if (tri_vert == 1u) { vert_offset = 1u; }               // vertex 1
        else if (tri_vert == 2u || tri_vert == 4u) { vert_offset = 2u; }  // vertex 2
        else { vert_offset = 3u; }                                   // vertex 3

        indices[idx] = base_vertex + vert_offset;
    }
}
";
