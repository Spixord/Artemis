use crate::core::overlay::state::OverlayMode;
use crate::core::resources::pools::MeshHandle;
use crate::core::runtime::types::{ExecutionContext, Tape, ValueStore};

pub fn mesh_input_handler(
    op_idx: usize,
    tape: &Tape,
    values: &mut ValueStore,
    ctx: &mut ExecutionContext,
) {
    let output_base = tape.output_base[op_idx] as usize;
    let out_reg = tape.outputs.get(output_base).copied().unwrap_or(0);
    if let Some(handle) = ctx.source_mesh_handle {
        values.set_handle(out_reg as usize, MeshHandle(handle));
    }
}

pub fn selection_group_handler(
    op_idx: usize,
    tape: &Tape,
    values: &mut ValueStore,
    ctx: &mut ExecutionContext,
) {
    let input_base = tape.input_base[op_idx] as usize;
    let output_base = tape.output_base[op_idx] as usize;

    let mesh_reg = tape.inputs.get(input_base).copied().unwrap_or(0) as usize;
    let query_mode = tape.inputs.get(input_base + 1).copied().unwrap_or(0);
    let elem_type_baked = tape.inputs.get(input_base + 2).copied().unwrap_or(2) as u8;

    let mesh_handle = values.resolve_mesh(mesh_reg);

    let (indices, elem_type): (Vec<u32>, u8) = match query_mode {
        0 => ctx
            .pending_selection
            .clone()
            .unwrap_or((vec![], elem_type_baked)),
        1 => (vec![], elem_type_baked), // BBox — future
        2 => (vec![], elem_type_baked), // All  — future
        _ => (vec![], elem_type_baked), // None
    };

    let out_reg = tape.outputs.get(output_base).copied().unwrap_or(0);
    ctx.set_selection(out_reg, indices.clone());

    if let (Some(handle), Some(gpu)) = (mesh_handle, ctx.gpu.as_mut()) {
        gpu.apply_overlay_selection(handle.0 as usize, overlay_mode_from_u8(elem_type), &indices);
    }
}

pub fn mesh_output_handler(
    op_idx: usize,
    tape: &Tape,
    values: &mut ValueStore,
    ctx: &mut ExecutionContext,
) {
    let input_base = tape.input_base[op_idx] as usize;
    let mesh_reg = tape.inputs.get(input_base).copied().unwrap_or(0) as usize;
    let is_active = tape.inputs.get(input_base + 1).copied().unwrap_or(0) != 0;

    if !is_active {
        return;
    }

    if let Some(handle) = values.resolve_mesh(mesh_reg) {
        ctx.active_output_handle = Some(handle.0);
    }
}

fn overlay_mode_from_u8(v: u8) -> OverlayMode {
    match v {
        0 => OverlayMode::Vertex,
        1 => OverlayMode::Edge,
        _ => OverlayMode::Face,
    }
}
