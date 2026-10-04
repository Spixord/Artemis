use crate::core::resources::scene_object::SceneEntity;
use crate::core::runtime::executor::handler::OpFrame;
use crate::core::runtime::types::Tape;
use artemis_plugin_api::PortRuntimeValue;
use glam::Vec3A;

pub fn transform_handler(_: u32, op_idx: usize, tape: &Tape, frame: &mut OpFrame) {
    let input_base = tape.input_base[op_idx] as usize;
    let output_base = tape.output_base[op_idx] as usize;
    let reg = tape.inputs.get(input_base).copied().unwrap_or_default() as usize;
    let out_reg = tape.outputs.get(output_base).copied().unwrap_or_default() as usize;

    let tx = f32::from_bits(tape.inputs.get(input_base + 1).copied().unwrap_or(0));
    let ty = f32::from_bits(tape.inputs.get(input_base + 2).copied().unwrap_or(0));
    let tz = f32::from_bits(tape.inputs.get(input_base + 3).copied().unwrap_or(0));

    let rx = f32::from_bits(tape.inputs.get(input_base + 4).copied().unwrap_or(0));
    let ry = f32::from_bits(tape.inputs.get(input_base + 5).copied().unwrap_or(0));
    let rz = f32::from_bits(tape.inputs.get(input_base + 6).copied().unwrap_or(0));

    let sx = f32::from_bits(
        tape.inputs
            .get(input_base + 7)
            .copied()
            .unwrap_or(0x3F800000),
    );
    let sy = f32::from_bits(
        tape.inputs
            .get(input_base + 8)
            .copied()
            .unwrap_or(0x3F800000),
    );
    let sz = f32::from_bits(
        tape.inputs
            .get(input_base + 9)
            .copied()
            .unwrap_or(0x3F800000),
    );

    let src_object_handle = match frame.resources().values().get(reg) {
        Some(PortRuntimeValue::Object(h)) => *h,
        _ => {
            return;
        }
    };

    if let Some(SceneEntity::Object { transform, .. }) = frame
        .runtime_mut()
        .scene_entities_mut()
        .object_mut(src_object_handle)
    {
        transform.set_local(
            Vec3A::new(tx, ty, tz),
            Vec3A::new(rx, ry, rz),
            Vec3A::new(sx, sy, sz),
        );
    }

    frame.write_value(out_reg, PortRuntimeValue::Object(src_object_handle));
}
