use crate::core::ops::modeling::prelude::{OpCtx, Selection};
use crate::core::ops::modeling::traits::Op;
use std::collections::HashMap;
use std::sync::{Arc, RwLock};

type OpBox = Box<dyn Op>;

static REGISTRY: once_cell::sync::Lazy<RwLock<HashMap<String, Arc<OpBox>>>> =
    once_cell::sync::Lazy::new(|| RwLock::new(HashMap::new()));

pub fn register_op(op: Box<dyn Op>) {
    let name = op.name().to_string();
    let mut reg = REGISTRY.write().unwrap();
    reg.insert(name, Arc::new(op));
}

/// Dispatch an op by name. The op returns a MeshSnapshot (new mesh state).
/// We apply that snapshot atomically using `apply_snapshot` (which updates ctx.mesh).
/// The returned string is a compact JSON describing the result (status + counts).
pub fn dispatch(
    name: &str,
    ctx: &mut OpCtx,
    sel: &Selection,
    params_json: &str,
) -> Result<String, String> {
    let reg = REGISTRY.read().unwrap();
    let op = reg
        .get(name)
        .ok_or_else(|| format!("Op '{}' not found", name))?;

    // Execute operator -> produces MeshSnapshot (redo state)
    let new_snapshot = op.execute(ctx, sel, params_json)?;

    // Apply snapshot atomically. apply_snapshot should update ctx.mesh and
    // return the previous mesh snapshot (for undo stack).
    // We ignore the undo here but a caller (registry/transaction manager) can persist it.
    let _old_snapshot = crate::core::ops::modeling::transaction::apply_snapshot(ctx, new_snapshot);

    // Build result summary from updated mesh
    let result = serde_json::json!({
        "status": "ok",
        "vertex_count": ctx.mesh.vertex_count(),
        "loop_count": ctx.mesh.loops.len(),
        "face_count": ctx.mesh.face_counts.len(),
        "uv_pairs": ctx.mesh.uvs.len() / 2,
        "topology_version": ctx.mesh.topology_version(),
    });

    serde_json::to_string(&result).map_err(|e| e.to_string())
}

pub fn get_op(name: &str) -> Option<Arc<OpBox>> {
    let reg = REGISTRY.read().unwrap();
    reg.get(name).cloned()
}
