use crate::core::nodes::types::OpCode;
use crate::core::runtime::executor::handler::{OpFrame, OpRegistry};
use crate::core::runtime::types::{
    ExecKind, ExecutionContext, ExecutionResources, ExecutionRuntimeState, Tape, ValueStore,
};

impl Tape {
    pub fn run(
        &self,
        resources: &mut ExecutionResources,
        runtime: &mut ExecutionRuntimeState,
        ctx: &mut ExecutionContext,
        op_registry: &OpRegistry,
    ) {
        let mut last_kind: Option<ExecKind> = None;

        runtime.clear_active_output_handle();

        let cutoff = self.cutoff_op_exclusive(runtime.display_node_id());

        for segment in &self.segments {
            // Segment starts at or past the cutoff; nothing left to run.
            if segment.op_range.start as usize >= cutoff {
                break;
            }

            match (last_kind, segment.kind) {
                (Some(ExecKind::Cpu), ExecKind::Gpu) => {
                    self.handle_cpu_to_gpu(resources.values_mut(), ctx);
                }
                (Some(ExecKind::Gpu), ExecKind::Cpu) => {
                    self.handle_gpu_to_cpu(resources.values_mut(), ctx);
                }
                _ => {}
            }

            let end = (segment.op_range.end as usize).min(cutoff);
            self.run_range(
                segment.op_range.start as usize..end,
                resources,
                runtime,
                ctx,
                op_registry,
            );

            last_kind = Some(segment.kind);
        }

        self.publish_preview_output(resources, runtime);
    }

    fn cutoff_op_exclusive(&self, display_node_id: Option<u32>) -> usize {
        let Some(id) = display_node_id else {
            return self.opcodes.len();
        };
        self.op_node_owner
            .iter()
            .rposition(|&owner| owner == id)
            .map(|pos| pos + 1)
            // Node not found in tape; run all
            .unwrap_or(self.opcodes.len())
    }

    fn publish_preview_output(
        &self,
        resources: &mut ExecutionResources,
        runtime: &mut ExecutionRuntimeState,
    ) {
        runtime.clear_active_output_handle();

        let Some(display_id) = runtime.display_node_id() else {
            return;
        };

        // Primary: look for a Mesh-typed output register owned by this node
        let mesh_from_output = self
            .outputs
            .iter()
            .copied()
            .zip(self.output_owner.iter().copied())
            .find(|(_, owner)| *owner == display_id)
            .and_then(|(reg, _)| resources.values().resolve_mesh(reg as usize));

        if let Some(handle) = mesh_from_output {
            runtime.set_active_output_handle(Some(handle.0));
            return;
        }

        if let Some(op_idx) = self
            .op_node_owner
            .iter()
            .position(|&owner| owner == display_id)
        {
            let input_base = self.input_base[op_idx] as usize;
            let mesh_reg = self.inputs.get(input_base).copied().unwrap_or(0) as usize;
            if let Some(handle) = resources.values().resolve_mesh(mesh_reg) {
                runtime.set_active_output_handle(Some(handle.0));
            }
        }
    }

    fn run_range(
        &self,
        range: std::ops::Range<usize>,
        resources: &mut ExecutionResources,
        runtime: &mut ExecutionRuntimeState,
        ctx: &mut ExecutionContext,
        op_registry: &OpRegistry,
    ) {
        let mut frame = OpFrame::new(resources, runtime, ctx);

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
