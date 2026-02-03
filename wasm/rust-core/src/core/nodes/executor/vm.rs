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
    pub fn run(
        &self,
        regs: &mut Registers,
        res: &mut ResourceStack,
        ctx: &mut ExecutionContext,
        op_registry: &OpRegistry,
    ) {
        for (op_idx, &opcode) in self.opcodes.iter().enumerate() {
            let op = OpCode::try_from(self.opcodes[op_idx]).expect("Invalid opcode in tape");

            let handler = op_registry
                .get(op)
                .unwrap_or_else(|| panic!("No handler registered for opcode: {:?}", op));

            handler(op_idx, self, regs, res, ctx);
        }
    }
}
