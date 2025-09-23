use crate::core::mesh::Mesh;

/// Fan triangulation for convex faces
pub fn triangulate_mesh(mesh: &mut Mesh) {
    mesh.triangles.clear();
    let mut offset = 0usize;
    for &count in &mesh.face_counts {
        let k = count as usize;
        if k < 3 {
            offset += k;
            continue;
        }
        let base = mesh.loops[offset];
        for i in 1..(k - 1) {
            mesh.triangles.push(base);
            mesh.triangles.push(mesh.loops[offset + i]);
            mesh.triangles.push(mesh.loops[offset + i + 1]);
        }
        offset += k;
    }
}
