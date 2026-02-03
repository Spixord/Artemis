use crate::core::domains::modeling::prelude::MeshSnapshot;
use crate::core::mesh::Mesh;

pub fn compute_vertex_normals_snapshot(mesh: &Mesh) -> MeshSnapshot {
    let mut snap = MeshSnapshot::default();

    // copy positions and other arrays
    snap.positions = Vec::from(mesh.positions());
    snap.indices = Vec::from(mesh.triangles());
    snap.uvs = Vec::from(mesh.uvs());
    snap.loops = Vec::from(mesh.loops());
    snap.face_counts = Vec::from(mesh.face_counts());

    let vcount = mesh.vertex_count();
    if vcount == 0 {
        return snap;
    }

    let mut accum: Vec<[f32; 3]> = vec![[0.0f32; 3]; vcount];

    // iterate triangles, accumulate face normals into vertices
    for tri in mesh.triangles().chunks_exact(3) {
        let i0 = tri[0] as usize;
        let i1 = tri[1] as usize;
        let i2 = tri[2] as usize;
        if i0 >= vcount || i1 >= vcount || i2 >= vcount {
            continue;
        }

        let p0 = get_pos(mesh, i0);
        let p1 = get_pos(mesh, i1);
        let p2 = get_pos(mesh, i2);

        let u = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
        let v = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
        let n = [
            u[1] * v[2] - u[2] * v[1],
            u[2] * v[0] - u[0] * v[2],
            u[0] * v[1] - u[1] * v[0],
        ];

        accum[i0][0] += n[0];
        accum[i0][1] += n[1];
        accum[i0][2] += n[2];

        accum[i1][0] += n[0];
        accum[i1][1] += n[1];
        accum[i1][2] += n[2];

        accum[i2][0] += n[0];
        accum[i2][1] += n[1];
        accum[i2][2] += n[2];
    }

    // normalize and write into snapshot.normals
    snap.normals = Vec::with_capacity(vcount * 3);
    for a in accum {
        let len = (a[0] * a[0] + a[1] * a[1] + a[2] * a[2]).sqrt();
        let n = if len > 1e-8 {
            [a[0] / len, a[1] / len, a[2] / len]
        } else {
            [0.0, 0.0, 1.0]
        };
        snap.normals.push(n[0]);
        snap.normals.push(n[1]);
        snap.normals.push(n[2]);
    }

    snap
}

fn get_pos(mesh: &Mesh, vi: usize) -> [f32; 3] {
    let b = vi * 3;
    if b + 2 >= mesh.positions().len() {
        [0.0, 0.0, 0.0]
    } else {
        [
            mesh.positions()[b],
            mesh.positions()[b + 1],
            mesh.positions()[b + 2],
        ]
    }
}
