use crate::core::nodes::types::{OpCode, SEL_CONNECTED_SENTINEL};
use crate::core::runtime::executor::handler::OpRegistry;
use crate::core::runtime::types::{ExecKind, ExecutionContext, SelectionSource, Tape, ValueStore};
use wasm_bindgen::JsValue;

impl Tape {
    pub fn run(
        &self,
        values: &mut ValueStore,
        ctx: &mut ExecutionContext,
        op_registry: &OpRegistry,
    ) {
        let mut last_kind: Option<ExecKind> = None;

        for segment in &self.segments {
            web_sys::console::log_1(&format!("segment {:?}", &segment).into());
            match (last_kind, segment.kind) {
                (Some(ExecKind::Cpu), ExecKind::Gpu) => {
                    self.handle_cpu_to_gpu(values, ctx);
                }
                (Some(ExecKind::Gpu), ExecKind::Cpu) => {
                    self.handle_gpu_to_cpu(values, ctx);
                }
                _ => {
                    web_sys::console::log_1(&JsValue::from_str("none of above").into());
                }
            }

            self.run_range(
                segment.op_range.start as usize..segment.op_range.end as usize,
                values,
                ctx,
                op_registry,
            );

            last_kind = Some(segment.kind);
        }
    }

    fn run_range(
        &self,
        range: std::ops::Range<usize>,
        values: &mut ValueStore,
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

            handler(op_idx, self, values, ctx);
        }
    }

    fn handle_gpu_to_cpu(&self, _values: &mut ValueStore, _ctx: &mut ExecutionContext) {
        // Future: readback + fencing
    }

    fn handle_cpu_to_gpu(&self, _values: &mut ValueStore, _ctx: &mut ExecutionContext) {
        // Future: upload + staging sync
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
