use crate::core::nodes::executor::handler::OpRegistry;
use crate::core::nodes::types::*;

impl TryFrom<u32> for OpCode {
    type Error = ();

    fn try_from(v: u32) -> Result<Self, Self::Error> {
        match v {
            0 => Ok(OpCode::GenerateCube),
            _ => Err(()),
        }
    }
}

impl Tape {
    pub fn run(&self, regs: &mut Registers, res: &mut ResourceStack, ctx: &mut ExecutionContext, op_registry: &OpRegistry,) {
        for segment in &self.segments {
            match segment {
                ExecSegment::Cpu { range } => {
                    for i in range.clone() {
                        let op_idx = i as usize;
                        let op = OpCode::try_from(self.opcodes[op_idx]).expect("Invalid opcode in tape");;

                        let handler = op_registry.get(op)
                            .unwrap_or_else(|| panic!("No handler registered for opcode: {:?}", op));

                        // call handler
                        handler(op_idx, self, regs, res, ctx);
                    }
                }
                ExecSegment::Gpu { range } => {
                    if let Some(gpu) = ctx.gpu {
                        let raw_op = self.opcodes[range.start as usize];
                        let op = OpCode::try_from(raw_op).expect("Invalid GPU OpCode");

                        gpu.dispatch_batch(op, range.clone(), regs);
                    }
                }
            }
        }
    }
}