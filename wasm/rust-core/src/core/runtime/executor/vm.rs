use crate::core::nodes::types::OpCode;
use crate::core::runtime::executor::handler::{OpFrame, OpRegistry};
use crate::core::runtime::types::{
    ExecKind, ExecutionContext, ExecutionMapping, ExecutionResources, ExecutionRuntimeState, Tape,
    ValueStore,
};
use wasm_bindgen::JsValue;

impl Tape {
    pub fn run(
        &self,
        resources: &mut ExecutionResources,
        mapping: &mut ExecutionMapping,
        runtime: &mut ExecutionRuntimeState,
        ctx: &mut ExecutionContext,
        op_registry: &OpRegistry,
    ) {
        let mut last_kind: Option<ExecKind> = None;

        for segment in &self.segments {
            web_sys::console::log_1(&format!("segment {:?}", &segment).into());
            match (last_kind, segment.kind) {
                (Some(ExecKind::Cpu), ExecKind::Gpu) => {
                    self.handle_cpu_to_gpu(resources.values_mut(), ctx);
                }
                (Some(ExecKind::Gpu), ExecKind::Cpu) => {
                    self.handle_gpu_to_cpu(resources.values_mut(), ctx);
                }
                _ => {
                    web_sys::console::log_1(&JsValue::from_str("none of above").into());
                }
            }

            self.run_range(
                segment.op_range.start as usize..segment.op_range.end as usize,
                resources,
                mapping,
                runtime,
                ctx,
                op_registry,
            );

            last_kind = Some(segment.kind);
        }
    }

    fn run_range(
        &self,
        range: std::ops::Range<usize>,
        resources: &mut ExecutionResources,
        mapping: &mut ExecutionMapping,
        runtime: &mut ExecutionRuntimeState,
        ctx: &mut ExecutionContext,
        op_registry: &OpRegistry,
    ) {
        let mut frame = OpFrame::new(resources, mapping, runtime, ctx);

        for op_idx in range {
            let opcode = self.opcodes[op_idx];
            let op =
                OpCode::try_from(opcode).unwrap_or_else(|_| panic!("invalid opcode {}", opcode));

            let handler = op_registry
                .get(op)
                .unwrap_or_else(|| panic!("no handler for opcode {:?}", op));

            handler(op_idx, self, &mut frame);
        }
    }

    fn handle_gpu_to_cpu(&self, _values: &mut ValueStore, _ctx: &mut ExecutionContext) {
        // Future: readback + fencing
    }

    fn handle_cpu_to_gpu(&self, _values: &mut ValueStore, _ctx: &mut ExecutionContext) {
        // Future: upload + staging sync
    }
}
