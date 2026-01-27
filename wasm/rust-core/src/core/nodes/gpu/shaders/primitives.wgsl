struct Params {
    size: f32,
}

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read_write> positions: array<f32>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
    let idx = id.x;
    // A flat-shaded cube has 24 corner vertices.
    if (idx >= 24u) { return; }

    let s = params.size * 0.5;

    var corners = array<u32, 24>(
        4u, 5u, 6u, 7u, // Front (+Z)
        1u, 0u, 3u, 2u, // Back  (-Z)
        0u, 4u, 7u, 3u, // Left  (-X)
        5u, 1u, 2u, 6u, // Right (+X)
        3u, 7u, 6u, 2u, // Top   (+Y)
        0u, 1u, 5u, 4u  // Bottom(-Y)
    );

    let corner_idx = corners[idx];

}