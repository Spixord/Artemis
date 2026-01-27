use crate::core::domains::modeling::prelude::{MeshSnapshot, OpCtx};
use std::result::Result;

/// Apply a full mesh snapshot atomically to the mesh stored in ctx.
/// Returns the previous mesh state as a MeshSnapshot (inverse) for undo.
pub fn apply_snapshot(ctx: &mut OpCtx, snap: MeshSnapshot) -> Result<MeshSnapshot, String> {
    // Capture current mesh as inverse snapshot
    let inverse = MeshSnapshot {
        positions: ctx.mesh.positions.clone(),
        normals: ctx.mesh.normals.clone(),
        uvs: ctx.mesh.uvs.clone(),
        indices: ctx.mesh.triangles.clone(),
        loops: ctx.mesh.loops.clone(),
        face_counts: ctx.mesh.face_counts.clone(),
    };

    // Replace mesh arrays atomically
    ctx.mesh.positions = snap.positions;
    ctx.mesh.normals = snap.normals;
    ctx.mesh.uvs = snap.uvs;
    ctx.mesh.triangles = snap.indices;
    ctx.mesh.loops = snap.loops;
    ctx.mesh.face_counts = snap.face_counts;

    // Mark dirty and rebuild topology/caches
    ctx.mesh.mark_dirty();
    ctx.mesh.ensure_topology_and_caches();

    // bump mesh version if you keep such a field
    if let Some(version) = ctx.mesh_version.checked_add(1) {
        ctx.mesh_version = version;
    }

    Ok(inverse)
}
