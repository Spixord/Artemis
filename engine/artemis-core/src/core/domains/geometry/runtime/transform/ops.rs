use crate::core::runtime::executor::handler::OpFrame;
use crate::core::runtime::types::Tape;
use artemis_plugin_api::PortRuntimeValue;

pub fn transform_handler(_: u32, op_idx: usize, tape: &Tape, frame: &mut OpFrame) {
    let input_base = tape.input_base[op_idx] as usize;
    let mesh_reg = tape.inputs.get(input_base).copied().unwrap_or_default() as usize;

    let tx = f32::from_bits(tape.inputs.get(input_base + 1).copied().unwrap_or(0));
    let ty = f32::from_bits(tape.inputs.get(input_base + 1).copied().unwrap_or(0));
    let tz = f32::from_bits(tape.inputs.get(input_base + 1).copied().unwrap_or(0));

    let src_handle = match frame.resources().values().get(mesh_reg) {
        Some(PortRuntimeValue::Mesh(h)) => *h,
        _ => return,
    };
}
