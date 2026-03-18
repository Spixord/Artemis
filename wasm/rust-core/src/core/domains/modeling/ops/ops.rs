use crate::core::nodes::types::{ExecutionContext, ResourceStack, Tape};
use crate::core::overlay::state::OverlayMode;

pub fn select_elements_handler(
    op_idx: usize,
    tape: &Tape,
    resource_stack: &mut ResourceStack,
    ctx: &mut ExecutionContext,
) {
    // Identify which mesh register this selection reads from (input 0).
    let mesh_handle = if tape.input_base.len() > op_idx {
        let input_index = tape.input_base[op_idx] as usize;
        if input_index < tape.inputs.len() {
            let reg = tape.inputs[input_index] as usize;
            resource_stack.resolve_mesh(reg, &ctx.meshes)
        } else {
            None
        }
    } else {
        None
    };

    let gpu_ctx = match ctx.gpu.as_mut() {
        Some(g) => g,
        None => return,
    };

    if let Some(pending) = ctx.pending_selection.take() {
        let handle_idx = pending.mesh_handle as usize;
        gpu_ctx.apply_overlay_selection(handle_idx, pending.mode, &pending.indices);
    }
}
