use crate::core::mesh::Mesh;

/// Compute vertex normals by averaging triangle face normals.
pub fn compute_vertex_normals(mesh: &mut Mesh) {
    let vcount = mesh.vertex_count();
    mesh.normals.clear();
    mesh.normals.resize(vcount * 3, 0.0);

    // accumulate triangle normals
    for tri in mesh.triangles.chunks(3) {
        if tri.len() < 3 { continue; }
        let i0 = tri[0] as usize * 3;
        let i1 = tri[1] as usize * 3;
        let i2 = tri[2] as usize * 3;

        let p0 = [mesh.positions[i0], mesh.positions[i0+1], mesh.positions[i0+2]];
        let p1 = [mesh.positions[i1], mesh.positions[i1+1], mesh.positions[i1+2]];
        let p2 = [mesh.positions[i2], mesh.positions[i2+1], mesh.positions[i2+2]];

        let u = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
        let v = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];

        let n = [
            u[1] * v[2] - u[2] * v[1],
            u[2] * v[0] - u[0] * v[2],
            u[0] * v[1] - u[1] * v[0]
        ];

        // accumulate face normal to each triangle vertex
        for &vidx in &tri[..3] {
            let offset = vidx as usize * 3;
            mesh.normals[offset] += n[0];
            mesh.normals[offset + 1] += n[1];
            mesh.normals[offset + 2] += n[2];
        }
    }

    // normalize
    for i in 0..vcount {
        let off = i * 3;
        let x = mesh.normals[off];
        let y = mesh.normals[off+1];
        let z = mesh.normals[off+2];
        let len = (x*x + y*y + z*z).sqrt();
        if len > 1e-8 {
            mesh.normals[off] = x / len;
            mesh.normals[off+1] = y / len;
            mesh.normals[off+2] = z / len;
        } else {
            mesh.normals[off] = 0.0;
            mesh.normals[off+1] = 0.0;
            mesh.normals[off+2] = 1.0;
        }
    }
}
