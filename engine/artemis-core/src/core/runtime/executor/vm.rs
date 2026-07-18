use crate::core::nodes::types::OpCode;
use crate::core::plugin::registry::PluginRegistry;
use crate::core::registry::CORE_REGISTRY;
use crate::core::runtime::executor::handler::{OpFrame, OpRegistry};
use crate::core::runtime::graph::compiler::pack_node_port;
use crate::core::runtime::types::{
    ExecKind, ExecutionContext, ExecutionResources, ExecutionRuntimeState,
    NodeFingerprintInputKind, Tape, ValueStore,
};
use artemis_plugin_api::ExecutionPolicy;
use std::cell::RefCell;
use std::hash::{DefaultHasher, Hash, Hasher};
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

        for &node_id in &self.node_order {
            let Some(range) = self.node_op_ranges.get(&node_id).cloned() else {
                continue;
            };

            if let Some(limit) = cutoff {
                if range.start as usize >= limit {
                    break;
                }
            }

            let policy = self
                .node_exec_policy
                .get(&node_id)
                .copied()
                .unwrap_or(ExecutionPolicy::Always);

            let fingerprint = {
                let rt = runtime.borrow();
                self.node_fingerprint(node_id, &rt)
            };

            let should_run = match policy {
                ExecutionPolicy::Always => true,
                ExecutionPolicy::Incremental => {
                    let rt = runtime.borrow();
                    rt.node_revision(node_id) == 0
                        || rt.node_fingerprint(node_id) != Some(fingerprint)
                }
            };

            if !should_run {
                continue;
            }

            let kind = self.kind_for_node(node_id);
            match (last_kind, kind) {
                (Some(ExecKind::Cpu), ExecKind::Gpu) => {
                    self.handle_cpu_to_gpu(resources.values_mut(), ctx)
                }
                (Some(ExecKind::Gpu), ExecKind::Cpu) => {
                    self.handle_gpu_to_cpu(resources.values_mut(), ctx)
                }
                _ => {}
            }

            let start = range.start as usize;
            let end = cutoff.map_or(range.end as usize, |limit| (range.end as usize).min(limit));

            if start < end {
                self.run_range(
                    viewport_id,
                    start..end,
                    resources,
                    runtime.clone(),
                    ctx,
                    op_registry,
                    plugin_registry,
                );
            }

            runtime
                .borrow_mut()
                .commit_node_exec(node_id, fingerprint, policy);
            last_kind = Some(kind);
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

    fn node_fingerprint(&self, node_id: u32, runtime: &ExecutionRuntimeState) -> u64 {
        let mut hasher = DefaultHasher::new();
        node_id.hash(&mut hasher);
        runtime.node_state_revision(node_id).hash(&mut hasher);

        let Some(inputs) = self.node_input_fingerprints.get(&node_id) else {
            return hasher.finish();
        };

        for input in inputs {
            input.port.hash(&mut hasher);
            input.kind.hash(&mut hasher);

            let Some(&slot) = self.input_slots.get(&pack_node_port(node_id, input.port)) else {
                continue;
            };
            let slot = slot as usize;

            match input.kind {
                NodeFingerprintInputKind::ScalarBits => {
                    self.inputs
                        .get(slot)
                        .copied()
                        .unwrap_or(0)
                        .hash(&mut hasher);
                }
                NodeFingerprintInputKind::Vec3Bits => {
                    for i in 0..3 {
                        self.inputs
                            .get(slot + i)
                            .copied()
                            .unwrap_or(0)
                            .hash(&mut hasher);
                    }
                }
                NodeFingerprintInputKind::StringBytes => {
                    let offset = self.inputs.get(slot).copied().unwrap_or(0) as usize;
                    let len = self.inputs.get(slot + 1).copied().unwrap_or(0) as usize;
                    if let Some(bytes) = self.constants.get(offset..offset.saturating_add(len)) {
                        bytes.hash(&mut hasher);
                    }
                }
                NodeFingerprintInputKind::AssetRef => {
                    let asset_ref = self.inputs.get(slot).copied().unwrap_or(u32::MAX);
                    asset_ref.hash(&mut hasher);
                }
                NodeFingerprintInputKind::ValueRef => {
                    let reg = self.inputs.get(slot).copied().unwrap_or(u32::MAX);
                    match self.output_reg_owner.get(&reg) {
                        Some(&owner) => runtime.node_revision(owner).hash(&mut hasher),
                        None => reg.hash(&mut hasher),
                    }
                }
            }
        }

        hasher.finish()
    }

    fn kind_for_node(&self, node_id: u32) -> ExecKind {
        let Some(range) = self.node_op_ranges.get(&node_id) else {
            return ExecKind::Cpu;
        };
        for op_idx in range.start as usize..range.end as usize {
            if let Ok(core_op) = OpCode::try_from(self.opcodes[op_idx]) {
                if CORE_REGISTRY.get_shader(core_op).is_some() {
                    return ExecKind::Gpu;
                }
            }
        }
        ExecKind::Cpu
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
