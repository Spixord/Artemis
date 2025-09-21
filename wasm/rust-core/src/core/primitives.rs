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

// NEW: Quad-based cube for topology overlay
pub fn make_cube_quads() -> QuadMesh {
    let mut m = QuadMesh::with_capacity(8, 6);

    // 8 unique vertices (no duplication)
    m.positions = vec![
        -1.0, -1.0, -1.0,  // 0: back-bottom-left
        1.0, -1.0, -1.0,   // 1: back-bottom-right
        1.0,  1.0, -1.0,   // 2: back-top-right
        -1.0,  1.0, -1.0,  // 3: back-top-left
        -1.0, -1.0,  1.0,  // 4: front-bottom-left
        1.0, -1.0,  1.0,   // 5: front-bottom-right
        1.0,  1.0,  1.0,   // 6: front-top-right
        -1.0,  1.0,  1.0,  // 7: front-top-left
    ];

    // 6 quad faces (4 indices each)
    m.quad_indices = vec![
        4, 5, 6, 7,  // front
        1, 0, 3, 2,  // back
        0, 4, 7, 3,  // left
        5, 1, 2, 6,  // right
        3, 7, 6, 2,  // top
        0, 1, 5, 4,  // bottom
    ];

    // Face normals for each quad
    m.face_normals = vec![
        0.0, 0.0, 1.0,   // front
        0.0, 0.0, -1.0,  // back
        -1.0, 0.0, 0.0,  // left
        1.0, 0.0, 0.0,   // right
        0.0, 1.0, 0.0,   // top
        0.0, -1.0, 0.0,  // bottom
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

// NEW: Quad-based sphere for topology overlay
pub fn make_sphere_quads(radius: f32, width_segments: u32, height_segments: u32) -> QuadMesh {
    let ws = width_segments.max(3) as usize;
    let hs = height_segments.max(2) as usize;
    let mut m = QuadMesh::with_capacity((ws+1)*(hs+1), ws*hs);

    // Generate vertices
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
        }
    }

    // Generate quad indices and face normals
    for y in 0..hs {
        for x in 0..ws {
            let first = (y * (ws + 1) + x) as u32;
            let second = (first + ws as u32 + 1) as u32;

            // Quad: first -> first+1 -> second+1 -> second
            m.quad_indices.push(first);
            m.quad_indices.push(first + 1);
            m.quad_indices.push(second + 1);
            m.quad_indices.push(second);

            // Calculate face normal (simplified - use center of quad)
            let center_u = (x as f32 + 0.5) / ws as f32;
            let center_v = (y as f32 + 0.5) / hs as f32;
            let center_phi = center_v * std::f32::consts::PI;
            let center_theta = center_u * std::f32::consts::PI * 2.0;

            let nx = center_phi.sin() * center_theta.cos();
            let ny = center_phi.cos();
            let nz = center_phi.sin() * center_theta.sin();

            m.face_normals.push(nx);
            m.face_normals.push(ny);
            m.face_normals.push(nz);
        }
    }

    m
}

#[derive(Debug, Clone)]
pub struct QuadMesh {
    pub positions: Vec<f32>,
    pub quad_indices: Vec<u32>,  // groups of 4 indices per quad
    pub face_normals: Vec<f32>,  // 3 floats per quad face
}

impl QuadMesh {
    pub fn new() -> Self {
        Self {
            positions: Vec::new(),
            quad_indices: Vec::new(),
            face_normals: Vec::new(),
        }
    }

    pub fn with_capacity(vert_count: usize, quad_count: usize) -> Self {
        Self {
            positions: Vec::with_capacity(vert_count * 3),
            quad_indices: Vec::with_capacity(quad_count * 4),
            face_normals: Vec::with_capacity(quad_count * 3),
        }
    }

    pub fn vertex_count(&self) -> usize {
        self.positions.len() / 3
    }

    pub fn quad_count(&self) -> usize {
        self.quad_indices.len() / 4
    }
}