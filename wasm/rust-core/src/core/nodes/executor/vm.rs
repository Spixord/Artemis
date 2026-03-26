use crate::core::nodes::executor::handler::OpRegistry;
use crate::core::nodes::types::*;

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

    pub fn read_selection_source(&self, slot: usize) -> Result<SelectionSource, String> {
        let first = self.inputs.get(slot).copied().ok_or_else(|| {
            format!(
                "read_selection_source: slot {} out of range (inputs len={})",
                slot,
                self.inputs.len()
            )
        })?;
        let second = self.inputs.get(slot + 1).copied().ok_or_else(|| {
            format!(
                "read_selection_source: slot+1 ({}) out of range (inputs len={})",
                slot + 1,
                self.inputs.len()
            )
        })?;

        if first == SEL_CONNECTED_SENTINEL {
            return Ok(SelectionSource::Register(second));
        }

        let byte_offset = first as usize;
        let count = second as usize;
        let byte_end = byte_offset + count * 4;

        if byte_end > self.constants.len() {
            return Err(format!(
                "read_selection_source: baked selection at offset {} len {} overruns constants (len={})",
                byte_offset,
                count,
                self.constants.len()
            ));
        }

        let indices = self.constants[byte_offset..byte_end]
            .chunks_exact(4)
            .map(|b| u32::from_le_bytes([b[0], b[1], b[2], b[3]]))
            .collect();

        Ok(SelectionSource::Baked(indices))
    }
}
