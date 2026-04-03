use crate::core::overlay::state::OverlayMode;
use crate::core::resources::pools::MeshHandle;
use crate::core::runtime::types::{ExecutionContext, SelectionSource, Tape, ValueStore};

pub fn copy_mesh_handle_handler(
    op_idx: usize,
    tape: &Tape,
    values: &mut ValueStore,
    _ctx: &mut ExecutionContext,
) {
    let input_base = tape.input_base[op_idx] as usize;
    let output_base = tape.output_base[op_idx] as usize;
    let handle_u32 = tape.inputs.get(input_base).copied().unwrap_or(0);
    let out_reg = tape.outputs.get(output_base).copied().unwrap_or(0);
    values.set_handle(out_reg as usize, MeshHandle(handle_u32));
}

pub fn select_elements_handler(
    op_idx: usize,
    tape: &Tape,
    values: &mut ValueStore,
    ctx: &mut ExecutionContext,
) {
    let input_base = tape.input_base[op_idx] as usize;
    let output_base = tape.output_base[op_idx] as usize;

    let mesh_reg = tape.inputs.get(input_base).copied().unwrap_or(0) as usize;
    let mesh_handle = values.resolve_mesh(mesh_reg);

    let indices = resolve_selection(tape, ctx, input_base + 1);

    let mode_raw = tape.inputs.get(input_base + 3).copied().unwrap_or(u32::MAX);
    let overlay_mode = overlay_mode_from_u32(mode_raw);

    let out_reg = tape.outputs.get(output_base).copied().unwrap_or(0);
    ctx.set_selection(out_reg, indices.clone());

    if let (Some(handle), Some(gpu)) = (mesh_handle, ctx.gpu.as_mut()) {
        gpu.apply_overlay_selection(handle.0 as usize, overlay_mode, &indices);
    }
}

fn resolve_selection(tape: &Tape, ctx: &ExecutionContext, sel_slot: usize) -> Vec<u32> {
    match tape.read_selection_source(sel_slot) {
        Ok(SelectionSource::Baked(indices)) => indices,
        Ok(SelectionSource::Register(src_reg)) => {
            ctx.get_selection(src_reg).cloned().unwrap_or_default()
        }
        Err(msg) => panic!("select_elements_handler: corrupt tape — {}", msg),
    }
}

fn overlay_mode_from_u32(v: u32) -> OverlayMode {
    match v {
        0 => OverlayMode::Vertex,
        1 => OverlayMode::Edge,
        _ => OverlayMode::Face,
    }
}
