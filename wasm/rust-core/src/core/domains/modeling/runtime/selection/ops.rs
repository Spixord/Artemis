use crate::core::overlay::state::OverlayMode;
use crate::core::runtime::executor::handler::OpFrame;
use crate::core::runtime::types::Tape;

pub fn selection_group_handler(op_idx: usize, tape: &Tape, frame: &mut OpFrame) {
    let input_base = tape.input_base[op_idx] as usize;
    let output_base = tape.output_base[op_idx] as usize;

    let mesh_reg = tape.inputs.get(input_base).copied().unwrap_or(0) as usize;
    let query_mode = tape.inputs.get(input_base + 1).copied().unwrap_or(0);
    let elem_type_baked = tape.inputs.get(input_base + 2).copied().unwrap_or(2) as u8;

    let node_id = tape.output_owner.get(output_base).copied().unwrap_or(0);
    let out_reg = tape.outputs.get(output_base).copied().unwrap_or(0);
    let mesh_handle = frame.resources().values().resolve_mesh(mesh_reg);

    let mut indices = frame
        .runtime()
        .selection(node_id)
        .cloned()
        .unwrap_or_default();

    match query_mode {
        0 => {
            // Viewport-driven selection: use the node-owned runtime state as-is.
        }
        1 => {
            // Bounding box: future.
        }
        2 => {
            // All: future.
        }
        3 => {
            indices.clear();
        }
        _ => {}
    }

    frame.runtime_mut().set_selection(out_reg, indices.clone());

    let is_display = frame.runtime().display_node_id() == Some(node_id);
    if is_display {
        // frame.runtime_mut().set_display_node_accepts_picks(true);
        if let (Some(handle), Some(gpu)) = (mesh_handle, frame.ctx_mut().gpu.as_mut()) {
            gpu.apply_overlay_selection(
                handle.0 as usize,
                OverlayMode::from_u8(elem_type_baked),
                &indices,
            );
        }
    }
}
