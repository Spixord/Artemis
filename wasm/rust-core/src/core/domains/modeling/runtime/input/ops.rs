use crate::core::resources::pools::MeshHandle;
use crate::core::runtime::executor::handler::OpFrame;
use crate::core::runtime::types::Tape;

pub fn mesh_input_handler(op_idx: usize, tape: &Tape, frame: &mut OpFrame) {
    let output_base = tape.output_base[op_idx] as usize;
    let out_reg = tape.outputs.get(output_base).copied().unwrap_or(0);
    if let Some(handle) = frame.runtime().source_mesh_handle() {
        frame
            .resources_mut()
            .values_mut()
            .set_mesh_handle(out_reg as usize, MeshHandle(handle));
    }
}
