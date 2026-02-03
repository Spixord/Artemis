use crate::core::domains::modeling::prelude::MeshSnapshot;
use crate::core::mesh::Mesh;

/// Using fan triangulation for now, need to change to a more sophisticated algorithm
pub fn triangulate_snapshot(mesh: &Mesh) -> MeshSnapshot {
    let mut snap = MeshSnapshot::default();

    snap.positions = Vec::from(mesh.positions());
    snap.normals = Vec::from(mesh.normals());
    snap.uvs = Vec::from(mesh.uvs());
    snap.loops = Vec::from(mesh.loops());
    snap.face_counts = Vec::from(mesh.face_counts());

    let mut triangles: Vec<u32> = Vec::new();
    let mut offset = 0usize;

    for &count in mesh.face_counts() {
        let k = count as usize;
        if k < 3 {
            offset += k;
            continue;
        }
        let base = mesh.loops()[offset];
        for i in 1..(k - 1) {
            triangles.push(base);
            triangles.push(mesh.loops()[offset + i]);
            triangles.push(mesh.loops()[offset + i + 1]);
        }
        offset += k;
    }

    snap.indices = triangles;
    snap
}
