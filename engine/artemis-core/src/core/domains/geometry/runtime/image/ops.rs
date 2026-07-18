use crate::core::runtime::executor::handler::OpFrame;
use crate::core::runtime::types::Tape;

pub fn reference_image_handler(_: u32, op_idx: usize, tape: &Tape, frame: &mut OpFrame) {}
