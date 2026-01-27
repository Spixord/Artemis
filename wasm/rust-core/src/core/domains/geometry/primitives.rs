use crate::core::builder::MeshBuilder;
use crate::core::mesh::Mesh;
use crate::core::domains::UVProjection;
use std::f32::consts::PI;

pub fn make_cube(size: f32) -> Mesh {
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

pub fn make_uv_sphere(radius: f32, width_segments: usize, height_segments: usize) -> Mesh {
    let ws = width_segments.max(3);
    let hs = height_segments.max(2);

    let mut b = MeshBuilder::new();

    let pos_for = |xi: usize, yi: usize| -> (f32, f32, f32) {
        let u = xi as f32 / ws as f32; // 0..1
        let v = yi as f32 / hs as f32; // 0..1
        let theta = u * 2.0 * PI; // longitude
        let phi = v * PI; // latitude (0..PI)
        let sin_phi = phi.sin();
        let cos_phi = phi.cos();
        let x = radius * sin_phi * theta.cos();
        let y = radius * cos_phi;
        let z = radius * sin_phi * theta.sin();
        (x, y, z)
    };

    // Instead we duplicate vertices for each face for flat shading
    let mut next_index: u32 = 0;

    for y in 0..hs {
        for x in 0..ws {
            // corner coordinates in grid
            let xi0 = x;
            let xi1 = x + 1; // up to ws
            let yi0 = y;
            let yi1 = y + 1; // up to hs

            let (ax, ay, az) = pos_for(xi0, yi0);
            let (bx, by, bz) = pos_for(xi1, yi0);
            let (cx, cy, cz) = pos_for(xi1, yi1);
            let (dx, dy, dz) = pos_for(xi0, yi1);

            if y == 0 {
                // top cap - triangles that meet at the top ring (yi0 = 0)
                // Make triangle (A, C, D) where A is on the top row
                // Add three unique vertices
                b.add_vertex(ax, ay, az); // A
                let ia = next_index;
                next_index += 1;
                b.add_vertex(cx, cy, cz); // C (x+1, y+1)
                let ic = next_index;
                next_index += 1;
                b.add_vertex(dx, dy, dz); // D (x, y+1)
                let id = next_index;
                next_index += 1;

                b.begin_face();
                b.push_face_vertex(ia);
                b.push_face_vertex(ic);
                b.push_face_vertex(id);
                b.close_face();
            } else if y == hs - 1 {
                // bottom cap - triangles that meet at bottom ring (yi1 = hs)
                // Make triangle (A, B, C)
                b.add_vertex(ax, ay, az); // A (x, y)
                let ia = next_index;
                next_index += 1;
                b.add_vertex(bx, by, bz); // B (x+1, y)
                let ib = next_index;
                next_index += 1;
                b.add_vertex(cx, cy, cz); // C (x+1, y+1 = hs)
                let ic = next_index;
                next_index += 1;

                b.begin_face();
                b.push_face_vertex(ia);
                b.push_face_vertex(ib);
                b.push_face_vertex(ic);
                b.close_face();
            } else {
                // middle quad -> create quad face with 4 unique vertices (A,B,C,D)
                b.add_vertex(ax, ay, az); // A
                let ia = next_index;
                next_index += 1;
                b.add_vertex(bx, by, bz); // B
                let ib = next_index;
                next_index += 1;
                b.add_vertex(cx, cy, cz); // C
                let ic = next_index;
                next_index += 1;
                b.add_vertex(dx, dy, dz); // D
                let id = next_index;
                next_index += 1;

                b.begin_face();
                b.push_face_vertex(ia);
                b.push_face_vertex(ib);
                b.push_face_vertex(ic);
                b.push_face_vertex(id);
                b.close_face();
            }
        }
    }

    b.finalize(UVProjection::Equirectangular)
}
