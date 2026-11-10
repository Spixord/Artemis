use crate::core::error::ArtemisError;
use crate::core::nodes::types::{GeometryRequirements, OpCode};
use crate::core::plugin::registry::PluginRegistry;
use crate::core::runtime::executor::handler::{OpFrame, OpRegistry};
use crate::core::runtime::graph::compiler::pack_node_port;
use crate::core::runtime::types::{
    ExecutionContext, ExecutionResources, ExecutionRuntimeState, NodeFingerprintInputKind, Tape,
};
use artemis_plugin_api::{ExecutionPolicy, MeshHandle, NodeHandle, PortRuntimeValue};
use std::hash::{DefaultHasher, Hash, Hasher};

impl Tape {
    pub fn run(
        &self,
        resources: &mut ExecutionResources,
        runtime: &mut ExecutionRuntimeState,
        ctx: &mut ExecutionContext,
        op_registry: &OpRegistry,
        plugin_registry: Option<&PluginRegistry>,
    ) -> Result<(), ArtemisError> {
        let cutoff = runtime
            .display_node()
            .and_then(|node_id| self.node_op_end(node_id));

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

            let fingerprint = self.node_fingerprint(node_id, runtime);

            let should_run = match policy {
                ExecutionPolicy::Always => true,
                ExecutionPolicy::Incremental => {
                    runtime.node_revision(node_id) == 0
                        || runtime.node_fingerprint(node_id) != Some(fingerprint)
                }
            };

            if !should_run {
                runtime.sync_node_scene_output(node_id);
                continue;
            }

            let start = range.start as usize;
            let end = cutoff.map_or(range.end as usize, |limit| (range.end as usize).min(limit));

            if start < end {
                self.ensure_node_geometry_requirements(node_id, resources, runtime);

                self.run_range(
                    start..end,
                    resources,
                    runtime,
                    ctx,
                    op_registry,
                    plugin_registry,
                )?;

                runtime.sync_node_scene_output(node_id);

                if let Some(mesh_handle) =
                    runtime.scene_entities().mesh_for_node(NodeHandle(node_id))
                {
                    resources.mark_gpu_mesh_pending(mesh_handle);
                }
            }

            runtime.commit_node_exec(node_id, fingerprint, policy);
        }

        runtime.sync_display_mesh_from_node(self, resources);

        Ok(())
    }

    fn run_range(
        &self,
        range: std::ops::Range<usize>,
        resources: &mut ExecutionResources,
        runtime: &mut ExecutionRuntimeState,
        ctx: &mut ExecutionContext,
        op_registry: &OpRegistry,
        plugin_registry: Option<&PluginRegistry>,
    ) -> Result<(), ArtemisError> {
        let mut frame = OpFrame::new(resources, runtime, ctx);

        for op_idx in range {
            let opcode = self.opcodes[op_idx];

            if let Ok(core_op) = OpCode::try_from(opcode) {
                if let Some(handler) = op_registry.get(core_op) {
                    handler(op_idx, self, &mut frame);
                    continue;
                }
            }

            if let Some(plugin_registry) = plugin_registry {
                if plugin_registry.is_plugin_opcode(opcode) {
                    plugin_registry.eval_runtime(opcode, op_idx, self, &mut frame)?;

                    continue;
                }
            }

            return Err(ArtemisError::UnknownOpcode(opcode));
        }

        Ok(())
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
                    for offset in 0..3 {
                        self.inputs
                            .get(slot + offset)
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
                    self.inputs
                        .get(slot)
                        .copied()
                        .unwrap_or(u32::MAX)
                        .hash(&mut hasher);
                }
                NodeFingerprintInputKind::ValueRef => {
                    let register = self.inputs.get(slot).copied().unwrap_or(u32::MAX);

                    match self.output_reg_owner.get(&register) {
                        Some(&owner) => {
                            runtime.node_revision(owner).hash(&mut hasher);
                        }

                        None => {
                            register.hash(&mut hasher);
                        }
                    }
                }
            }
        }

        hasher.finish()
    }

    fn ensure_node_geometry_requirements(
        &self,
        node_id: u32,
        resources: &mut ExecutionResources,
        runtime: &ExecutionRuntimeState,
    ) {
        let requirements = self
            .node_geometry_requirements
            .get(&node_id)
            .copied()
            .unwrap_or_default();

        let Some(mesh_handle) =
            self.resolve_geometry_input(node_id, requirements, resources, runtime)
        else {
            return;
        };

        let Some(mesh) = resources.mesh_pool_mut().get_mut(mesh_handle) else {
            return;
        };

        if requirements.topology {
            mesh.ensure_topology();
        }

        if requirements.topology_geometry {
            mesh.ensure_topology_geometry();
        }

        if requirements.indices {
            mesh.ensure_indices();
        }

        if requirements.normals {
            mesh.ensure_normals();
        }

        if requirements.tangents {
            mesh.ensure_tangents();
        }
    }

    fn resolve_geometry_input(
        &self,
        node_id: u32,
        requirements: GeometryRequirements,
        resources: &ExecutionResources,
        runtime: &ExecutionRuntimeState,
    ) -> Option<MeshHandle> {
        let input_port = requirements.input_port?;

        let input_slot = *self.input_slots.get(&pack_node_port(node_id, input_port))? as usize;

        let input_value = self.inputs.get(input_slot).copied()?;

        // The input itself may already correspond to a mesh runtime value.
        if let Some(PortRuntimeValue::Mesh(mesh_handle)) =
            resources.values().get(input_value as usize)
        {
            return Some(*mesh_handle);
        }

        // Most graph-connected modeling inputs currently arrive as a register
        // whose producer owns the selection/mesh runtime state.
        let producer_id = self.owner_of_reg(input_value)?;

        if let Some(selection) = runtime.node_selection(producer_id) {
            return Some(selection.owner_mesh);
        }

        // Fallback: producer output is a mesh runtime value.
        match resources.values().get(input_value as usize) {
            Some(PortRuntimeValue::Mesh(mesh_handle)) => Some(*mesh_handle),
            _ => None,
        }
    }

    pub fn node_op_end(&self, node_id: NodeHandle) -> Option<usize> {
        self.node_op_ranges
            .get(&node_id.0)
            .map(|range| range.end as usize)
    }

    pub fn owner_of_reg(&self, register: u32) -> Option<u32> {
        self.outputs
            .iter()
            .position(|&candidate| candidate == register)
            .map(|index| self.output_owner[index])
    }
}
