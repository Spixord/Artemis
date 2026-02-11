use crate::core::nodes::types::{ExecutionContext, OpCode, Registers, ResourceStack, Tape};

pub type OpHandler = fn(
    op_idx: usize,
    tape: &Tape,
    regs: &mut Registers,
    resource_stack: &mut ResourceStack,
    ctx: &mut ExecutionContext,
);

pub struct OpRegistry {
    handlers: Vec<Option<OpHandler>>,
}

impl OpRegistry {
    pub fn new(max_opcode_exclusive: usize) -> Self {
        Self {
            handlers: vec![None; max_opcode_exclusive],
        }
    }

    pub fn register(&mut self, code: OpCode, handler: OpHandler) {
        let idx = code as usize;
        if idx >= self.handlers.len() {
            self.handlers.resize(idx + 1, None);
        }
        if self.handlers[idx].is_some() {
            panic!("opcode handler already registered for {:?}", code);
        }
        self.handlers[idx] = Some(handler);
    }

    #[inline(always)]
    pub fn get(&self, code: OpCode) -> Option<OpHandler> {
        self.handlers.get(code as usize).and_then(|o| *o)
    }
}
