use crate::core::nodes::types::OpCode;
use crate::core::plugin::registry::PluginRegistry;
use crate::core::runtime::executor::handler::{OpFrame, OpRegistry};
use crate::core::runtime::types::{
    ExecKind, ExecutionContext, ExecutionResources, ExecutionRuntimeState, Tape, ValueStore,
};
use std::cell::RefCell;
use std::rc::Rc;

impl Tape {
    pub fn run(
        &self,
        viewport_id: u32,
        resources: &mut ExecutionResources,
        runtime: Rc<RefCell<ExecutionRuntimeState>>,
        ctx: &mut ExecutionContext,
        op_registry: &OpRegistry,
        plugin_registry: Option<&PluginRegistry>,
    ) {
        runtime.borrow_mut().reset_all_object_transforms();

        let cutoff = {
            let rt = runtime.borrow();
            rt.display_node()
                .and_then(|node_id| self.node_op_end(node_id))
        };

        let mut last_kind: Option<ExecKind> = None;

        for segment in &self.segments {
            let seg_start = segment.op_range.start as usize;
            let seg_end = segment.op_range.end as usize;

            if let Some(limit) = cutoff {
                if seg_start >= limit {
                    break;
                }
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

            let end = cutoff.map_or(seg_end, |limit| seg_end.min(limit));
            if seg_start < end {
                self.run_range(
                    viewport_id,
                    seg_start..end,
                    resources,
                    runtime.clone(),
                    ctx,
                    op_registry,
                    plugin_registry,
                );
            }

            last_kind = Some(segment.kind);
        }
    }

    fn run_range(
        &self,
        viewport_id: u32,
        range: std::ops::Range<usize>,
        resources: &mut ExecutionResources,
        runtime: Rc<RefCell<ExecutionRuntimeState>>,
        ctx: &mut ExecutionContext,
        op_registry: &OpRegistry,
        plugin_registry: Option<&PluginRegistry>,
    ) {
        let mut frame = OpFrame::new(resources, runtime.clone(), ctx);

        for op_idx in range {
            let opcode = self.opcodes[op_idx];

            if let Ok(core_op) = OpCode::try_from(opcode) {
                if let Some(handler) = op_registry.get(core_op) {
                    handler(viewport_id, op_idx, self, &mut frame);
                    continue;
                }
            }

            if let Some(pr) = plugin_registry {
                if pr.is_plugin_opcode(opcode) {
                    if let Err(e) = pr.eval_runtime(opcode, op_idx, self, &mut frame) {
                        web_sys::console::log_1(
                            &format!("plugin opcode {} failed: {:?}", opcode, e).into(),
                        );
                    }
                    continue;
                }
            }

            panic!("no handler for opcode {}", opcode);
        }
    }

    pub fn node_op_end(&self, node_id: u32) -> Option<usize> {
        self.node_op_ranges.get(&node_id).map(|r| r.end as usize)
    }

    pub fn owner_of_reg(&self, reg: u32) -> Option<u32> {
        self.outputs
            .iter()
            .position(|&r| r == reg)
            .map(|i| self.output_owner[i])
    }

    fn handle_gpu_to_cpu(&self, _values: &mut ValueStore, _ctx: &mut ExecutionContext) {
        // Future: readback + fencing
    }

    fn handle_cpu_to_gpu(&self, _values: &mut ValueStore, _ctx: &mut ExecutionContext) {
        // Future: upload + staging sync
    }
}
