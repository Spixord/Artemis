use crate::core::mesh::Mesh;
use crate::core::domains::modeling::prelude::MeshSnapshot;

/// Re-triangulate faces into a triangle index buffer.
pub fn triangulate_snapshot(mesh: &Mesh) -> MeshSnapshot {
    let mut snap = MeshSnapshot::default();

    snap.positions = mesh.positions.clone();
    snap.normals = mesh.normals.clone();
    snap.uvs = mesh.uvs.clone();
    snap.loops = mesh.loops.clone();
    snap.face_counts = mesh.face_counts.clone();

    let mut triangles: Vec<u32> = Vec::new();
    let mut offset = 0usize;

    for &count in &mesh.face_counts {
        let k = count as usize;
        if k < 3 {
            offset += k;
            continue;
        }
        let base = mesh.loops[offset];
        for i in 1..(k - 1) {
            triangles.push(base);
            triangles.push(mesh.loops[offset + i]);
            triangles.push(mesh.loops[offset + i + 1]);
        }
        offset += k;
    }

    snap.indices = triangles;
    snap
}
