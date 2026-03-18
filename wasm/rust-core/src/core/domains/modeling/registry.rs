use crate::core::domains::modeling::prelude::{OpCtx, Selection};
use crate::core::domains::modeling::preview::{PreviewMode, PreviewResult};
use crate::core::domains::modeling::traits::Op;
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

/// Dispatch an op in commit mode (applies changes)
// pub fn dispatch(
//     name: &str,
//     ctx: &mut OpCtx,
//     sel: &Selection,
//     params_json: &str,
// ) -> Result<String, String> {
//     let reg = REGISTRY.read().unwrap();
//     let op = reg
//         .get(name)
//         .ok_or_else(|| format!("Op '{}' not found", name))?;
//
//     let new_snapshot = op.execute(ctx, sel, params_json)?;
//     let _old_snapshot =
//         crate::core::domains::modeling::transaction::apply_snapshot(ctx, new_snapshot);
//
//     let result = serde_json::json!({
//         "status": "ok",
//         "vertex_count": ctx.mesh.vertex_count(),
//         "loop_count": ctx.mesh.loops().len(),
//         "face_count": ctx.mesh.face_counts().len(),
//         "uv_pairs": ctx.mesh.uvs().len() / 2,
//         "topology_version": ctx.mesh.topology_version(),
//     });
//
//     serde_json::to_string(&result).map_err(|e| e.to_string())
// }

pub fn dispatch_preview(
    name: &str,
    ctx: &mut OpCtx,
    sel: &Selection,
    params_json: &str,
    sequence: u32,
) -> Result<PreviewResult, String> {
    let reg = REGISTRY.read().unwrap();
    let op = reg
        .get(name)
        .ok_or_else(|| format!("Op '{}' not found", name))?;

    // Execute preview on the provided context (which should already be a clone)
    let result = op.execute_preview(ctx, sel, params_json, PreviewMode::Preview, sequence)?;

    Ok(result)
}

pub fn get_op(name: &str) -> Option<Arc<OpBox>> {
    let reg = REGISTRY.read().unwrap();
    reg.get(name).cloned()
}
