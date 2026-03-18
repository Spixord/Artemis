use crate::core::nodes::executor::handler::OpRegistry;
use crate::core::nodes::types::*;

impl TryFrom<u32> for OpCode {
    type Error = ();

    fn try_from(v: u32) -> Result<Self, Self::Error> {
        match v {
            0 => Ok(OpCode::GenerateCube),
            1 => Ok(OpCode::SelectElements),
            _ => Err(()),
        }
    }
}

impl Tape {
    pub fn run(
        &self,
        resource: &mut ResourceStack,
        ctx: &mut ExecutionContext,
        op_registry: &OpRegistry,
    ) {
        let mut last_was_gpu = false;

        for (i, segment) in self.segments.iter().enumerate() {
            match segment {
                ExecSegment::Cpu { range } => {
                    if last_was_gpu {
                        self.handle_gpu_to_cpu(resource, ctx);
                    }

                    self.run_range(
                        range.start as usize..range.end as usize,
                        resource,
                        ctx,
                        op_registry,
                    );
                    last_was_gpu = false;
                }
                ExecSegment::Gpu { range } => {
                    // If we just came from CPU, we must flatten topology
                    if i > 0 && !last_was_gpu {
                        self.handle_cpu_to_gpu(resource, ctx);
                    }

                    self.run_range(
                        range.start as usize..range.end as usize,
                        resource,
                        ctx,
                        op_registry,
                    );

                    // if let Some(gpu_ctx) = ctx.gpu.as_mut() {
                    //     gpu_ctx.submit_commands();
                    // }
                    last_was_gpu = true;
                }
            }
        }
    }

    fn run_range(
        &self,
        range: std::ops::Range<usize>,
        resource: &mut ResourceStack,
        ctx: &mut ExecutionContext,
        op_registry: &OpRegistry,
    ) {
        for op_idx in range {
            let opcode = self.opcodes[op_idx];
            let op =
                OpCode::try_from(opcode).unwrap_or_else(|_| panic!("invalid opcode {}", opcode));
            let handler = op_registry
                .get(op)
                .unwrap_or_else(|| panic!("no handler for opcode {:?}", op));
            handler(op_idx, self, resource, ctx);
        }
    }

    fn handle_gpu_to_cpu(&self, resource: &mut ResourceStack, ctx: &mut ExecutionContext) {
        println!("Transition: Syncing GPU to CPU (Readbacks/Fencing)");
    }

    fn handle_cpu_to_gpu(&self, resource: &mut ResourceStack, ctx: &mut ExecutionContext) {
        println!("Transition: Streaming CPU updates to GPU (Flattening)");
    }
}
