use crate::core::runtime::executor::handler::OpFrame;
use crate::core::runtime::types::Tape;

pub fn mesh_output_handler(op_idx: usize, tape: &Tape, frame: &mut OpFrame) {
    let input_base = tape.input_base[op_idx] as usize;
    let mesh_reg = tape.inputs.get(input_base).copied().unwrap_or(0) as usize;
    let is_active = tape.inputs.get(input_base + 1).copied().unwrap_or(0) != 0;

    if !is_active {
        return;
    }

    if let Some(handle) = frame.values().resolve_mesh(mesh_reg) {
        frame.runtime_mut().set_active_output_handle(Some(handle.0));
    }
}
