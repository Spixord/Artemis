use crate::core::mesh::Mesh;

pub fn make_cube() -> Mesh {
    let mut m = Mesh::with_capacity(24, 36);
    // positions (24 verts)
    m.positions = vec![
        // Front
        -1.0, -1.0,  1.0,
        1.0, -1.0,  1.0,
        1.0,  1.0,  1.0,
        -1.0,  1.0,  1.0,
        // Back
        -1.0, -1.0, -1.0,
        -1.0,  1.0, -1.0,
        1.0,  1.0, -1.0,
        1.0, -1.0, -1.0,
        // Top
        -1.0,  1.0, -1.0,
        -1.0,  1.0,  1.0,
        1.0,  1.0,  1.0,
        1.0,  1.0, -1.0,
        // Bottom
        -1.0, -1.0, -1.0,
        1.0, -1.0, -1.0,
        1.0, -1.0,  1.0,
        -1.0, -1.0,  1.0,
        // Right
        1.0, -1.0,  1.0,
        1.0, -1.0, -1.0,
        1.0,  1.0, -1.0,
        1.0,  1.0,  1.0,
        // Left
        -1.0, -1.0, -1.0,
        -1.0, -1.0,  1.0,
        -1.0,  1.0,  1.0,
        -1.0,  1.0, -1.0,
    ];

    // indices (36)
    m.indices = vec![
        0,  1,  2,  0,  2,  3,
        4,  5,  6,  4,  6,  7,
        8,  9, 10,  8, 10, 11,
        12, 13, 14, 12, 14, 15,
        16, 17, 18, 16, 18, 19,
        20, 21, 22, 20, 22, 23,
    ];

    // normals (per-vertex face normals)
    m.normals = vec![
        // Front (0,0,1)
        0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0,
        // Back (0,0,-1)
        0.0, 0.0,-1.0, 0.0, 0.0,-1.0, 0.0, 0.0,-1.0, 0.0, 0.0,-1.0,
        // Top (0,1,0)
        0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0,
        // Bottom (0,-1,0)
        0.0,-1.0, 0.0, 0.0,-1.0, 0.0, 0.0,-1.0, 0.0, 0.0,-1.0, 0.0,
        // Right (1,0,0)
        1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0,
        // Left (-1,0,0)
        -1.0, 0.0, 0.0,-1.0, 0.0, 0.0,-1.0, 0.0, 0.0,-1.0, 0.0, 0.0,
    ];

    m
}

pub fn make_sphere(radius: f32, width_segments: u32, height_segments: u32) -> Mesh {
    let ws = width_segments.max(3) as usize;
    let hs = height_segments.max(2) as usize;
    let mut m = Mesh::with_capacity((ws+1)*(hs+1), ws*hs*6);

    // vertices & normals
    for y in 0..=hs {
        let v = y as f32 / hs as f32;
        let phi = v * std::f32::consts::PI;
        for x in 0..=ws {
            let u = x as f32 / ws as f32;
            let theta = u * std::f32::consts::PI * 2.0;

            let sx = phi.sin() * theta.cos();
            let sy = phi.cos();
            let sz = phi.sin() * theta.sin();

            m.positions.push(radius * sx);
            m.positions.push(radius * sy);
            m.positions.push(radius * sz);

            // normals
            m.normals.push(sx);
            m.normals.push(sy);
            m.normals.push(sz);
        }
    }

    // indices
    for y in 0..hs {
        for x in 0..ws {
            let first = (y * (ws + 1) + x) as u32;
            let second = (first + ws as u32 + 1) as u32;

            m.indices.push(first);
            m.indices.push(second);
            m.indices.push(first + 1);

            m.indices.push(second);
            m.indices.push(second + 1);
            m.indices.push(first + 1);
        }
    }

    m
}
