use crate::core::builder::MeshBuilder;
use crate::core::ops::UVProjection;

pub fn make_cube(size: f32) -> crate::core::mesh::Mesh {
    let h = size * 0.5;
    let mut b = MeshBuilder::new();

    // Front face
    b.begin_face();
    let v0 = b.add_vertex(-h, -h, h); // bottom right
    let v1 = b.add_vertex(h, -h, h);
    let v2 = b.add_vertex(h, h, h);
    let v3 = b.add_vertex(-h, h, h);
    b.push_face_vertex(v0);
    b.push_face_vertex(v1);
    b.push_face_vertex(v2);
    b.push_face_vertex(v3);
    b.close_face();

    // Back face
    b.begin_face();
    let v0 = b.add_vertex(h, -h, -h);
    let v1 = b.add_vertex(-h, -h, -h);
    let v2 = b.add_vertex(-h, h, -h);
    let v3 = b.add_vertex(h, h, -h);
    b.push_face_vertex(v0);
    b.push_face_vertex(v1);
    b.push_face_vertex(v2);
    b.push_face_vertex(v3);
    b.close_face();

    // Left face
    b.begin_face();
    let v0 = b.add_vertex(-h, -h, -h);
    let v1 = b.add_vertex(-h, -h, h);
    let v2 = b.add_vertex(-h, h, h);
    let v3 = b.add_vertex(-h, h, -h);
    b.push_face_vertex(v0);
    b.push_face_vertex(v1);
    b.push_face_vertex(v2);
    b.push_face_vertex(v3);
    b.close_face();

    // Right face
    b.begin_face();
    let v0 = b.add_vertex(h, -h, h);
    let v1 = b.add_vertex(h, -h, -h);
    let v2 = b.add_vertex(h, h, -h);
    let v3 = b.add_vertex(h, h, h);
    b.push_face_vertex(v0);
    b.push_face_vertex(v1);
    b.push_face_vertex(v2);
    b.push_face_vertex(v3);
    b.close_face();

    // Top face
    b.begin_face();
    let v0 = b.add_vertex(-h, h, h);
    let v1 = b.add_vertex(h, h, h);
    let v2 = b.add_vertex(h, h, -h);
    let v3 = b.add_vertex(-h, h, -h);
    b.push_face_vertex(v0);
    b.push_face_vertex(v1);
    b.push_face_vertex(v2);
    b.push_face_vertex(v3);
    b.close_face();

    // Bottom face
    b.begin_face();
    let v0 = b.add_vertex(-h, -h, -h);
    let v1 = b.add_vertex(h, -h, -h);
    let v2 = b.add_vertex(h, -h, h);
    let v3 = b.add_vertex(-h, -h, h);
    b.push_face_vertex(v0);
    b.push_face_vertex(v1);
    b.push_face_vertex(v2);
    b.push_face_vertex(v3);
    b.close_face();

    b.finalize(UVProjection::Box)
}

pub fn make_uv_sphere(radius: f32, width_segments: usize, height_segments: usize) -> crate::core::mesh::Mesh {
    let ws = width_segments.max(3);
    let hs = height_segments.max(2);
    let mut b = MeshBuilder::new();

    // Generate vertices
    for y in 0..=hs {
        let v = y as f32 / hs as f32;
        let phi = v * std::f32::consts::PI;
        let cos_phi = phi.cos();
        let sin_phi = phi.sin();

        for x in 0..=ws {
            let u = x as f32 / ws as f32;
            let theta = u * std::f32::consts::PI * 2.0;
            let cos_theta = theta.cos();
            let sin_theta = theta.sin();

            let px = radius * sin_phi * cos_theta;
            let py = radius * cos_phi;
            let pz = radius * sin_phi * sin_theta;

            b.add_vertex(px, py, pz);
        }
    }

    // Generate faces as quads
    for y in 0..hs {
        for x in 0..ws {
            // Calculate vertex indices
            let current = y * (ws + 1) + x;
            let next = y * (ws + 1) + ((x + 1) % (ws + 1));
            let current_next_row = (y + 1) * (ws + 1) + x;
            let next_next_row = (y + 1) * (ws + 1) + ((x + 1) % (ws + 1));

            // Handle poles specially
            if y == 0 {
                // Top cap - triangle
                b.begin_face();
                b.push_face_vertex(current as u32);
                b.push_face_vertex(next_next_row as u32);
                b.push_face_vertex(current_next_row as u32);
                b.close_face();
            } else if y == hs - 1 {
                // Bottom cap - triangle
                b.begin_face();
                b.push_face_vertex(current as u32);
                b.push_face_vertex(next as u32);
                b.push_face_vertex(current_next_row as u32);
                b.close_face();
            } else {
                // Middle section - quad
                b.begin_face();
                b.push_face_vertex(current as u32);
                b.push_face_vertex(next as u32);
                b.push_face_vertex(next_next_row as u32);
                b.push_face_vertex(current_next_row as u32);
                b.close_face();
            }
        }
    }

    b.finalize(UVProjection::Sphere)
}