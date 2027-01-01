use crate::core::nodes::types::{GeometryRequirements, OpPlan};
use crate::core::resources::mesh::SentMeshRevisions;
use crate::core::resources::pools::MeshPool;
use crate::core::resources::scene_object::{SceneEntityPool, SceneOutlinerNode};
use crate::core::runtime::frame::{MeshUpload, SceneUpdate};
use crate::core::runtime::graph::compiler::pack_node_port;
use artemis_plugin_api::{
    DisplayBinding, ExecutionPolicy, MeshHandle, NodeHandle, PortRuntimeValue,
};
use artemis_plugin_api::{ObjectHandle, PortDataType};
use artemis_shared::node::ViewSemantics;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::ops::Range;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum InputBindingKind {
    InlineScalar,
    InlineVec3,
    InlineString,

    ConnectedValue,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct PatchEntry {
    pub slot: usize,
    pub dtype: PortDataType,
}

impl PatchEntry {
    pub fn width(&self) -> usize {
        match self.dtype {
            PortDataType::Vec3 => 3,
            PortDataType::String | PortDataType::File => 2,
            _ => 1,
        }
    }

    pub fn kind(&self) -> InputBindingKind {
        match self.dtype {
            PortDataType::Vec3 => InputBindingKind::InlineVec3,
            PortDataType::String | PortDataType::File => InputBindingKind::InlineString,
            _ => InputBindingKind::InlineScalar,
        }
    }
}

pub type PatchMap = HashMap<(u32, u32), PatchEntry>;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum NodeFingerprintInputKind {
    ScalarBits,
    Vec3Bits,
    ValueRef,
    StringBytes,
    AssetRef,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub struct NodeInputFingerprint {
    pub port: u32,
    pub kind: NodeFingerprintInputKind,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct NodeExecState {
    pub fingerprint: u64,
    pub revision: u64,
}

/// Per-node scheduling record.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NodeInfo {
    pub id: u32,
    /// Contiguous op range this node emitted; empty if it emitted none.
    pub ops: Range<u32>,
    pub policy: ExecutionPolicy,
    pub view: ViewSemantics,
    pub geometry: GeometryRequirements,
    /// Hashing recipe per input port, used by the executor to build the node fingerprint.
    pub fingerprint: Vec<NodeInputFingerprint>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Tape {
    // per op
    pub opcodes: Vec<u32>,
    pub op_node_owner: Vec<u32>,
    pub metadata: Vec<Option<serde_json::Value>>,
    pub input_base: Vec<u32>,
    pub output_base: Vec<u32>, // first register this op writes
    // per input slot
    pub inputs: Vec<u32>,
    pub input_binding_kinds: Vec<InputBindingKind>,
    // per output slot
    pub outputs: Vec<u32>,
    pub constants: Vec<u8>,
    // per register
    pub reg_owner: Vec<u32>,
    // per node
    pub nodes: Vec<NodeInfo>,
    pub node_index: HashMap<u32, u32>,
    // port lookups
    pub input_slots: BTreeMap<u64, u32>,
    pub output_slots: BTreeMap<u64, u32>,
}

pub struct ValueStore {
    slots: Vec<Option<PortRuntimeValue>>,
}

impl Default for ValueStore {
    fn default() -> Self {
        Self::new()
    }
}

impl ValueStore {
    pub fn new() -> Self {
        Self { slots: Vec::new() }
    }

    fn ensure_slot(&mut self, reg_index: usize) {
        if self.slots.len() <= reg_index {
            self.slots.resize(reg_index + 1, None);
        }
    }

    pub fn set(&mut self, reg_index: usize, value: PortRuntimeValue) {
        self.ensure_slot(reg_index);
        self.slots[reg_index] = Some(value);
    }

    pub fn get(&self, reg_index: usize) -> Option<&PortRuntimeValue> {
        self.slots.get(reg_index)?.as_ref()
    }

    pub fn clear(&mut self) {
        self.slots.fill(None);
    }
}

#[derive(Serialize, Deserialize)]
pub enum RenderCommand {
    ApplyOverlaySelection {
        mesh_handle: MeshHandle,
        mode: u8,
        indices: Vec<u32>,
    },

    DispatchBoxPick {
        node_id: u32,
        selection: SelectionValue,
        display_revision: u64,
        object_handle: ObjectHandle,
        x0: f64,
        y0: f64,
        x1: f64,
        y1: f64,
        additive: bool,
    },

    DispatchPixelPick {
        node_id: u32,
        selection: SelectionValue,
        display_revision: u64,
        object_handle: ObjectHandle,
        pixel_x: f64,
        pixel_y: f64,
        additive: bool,
    },
}

pub struct ExecutionContext {
    render_commands: Vec<RenderCommand>,
}

impl Default for ExecutionContext {
    fn default() -> Self {
        Self {
            render_commands: Vec::new(),
        }
    }
}

impl ExecutionContext {
    pub fn push_render_command(&mut self, command: RenderCommand) {
        self.render_commands.push(command);
    }

    pub fn take_render_commands(&mut self) -> Vec<RenderCommand> {
        std::mem::take(&mut self.render_commands)
    }

    pub fn into_render_commands(self) -> Vec<RenderCommand> {
        self.render_commands
    }
}

#[derive(Debug, Clone, Copy)]
pub struct PendingSelectionPick {
    pub pixel_x: u32,
    pub pixel_y: u32,
    pub additive: bool,
}

#[derive(Debug, Clone)]
pub struct PendingBoxPick {
    pub x0: u32,
    pub y0: u32,
    pub x1: u32,
    pub y1: u32,
    pub additive: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct SelectionValue {
    pub owner_mesh: MeshHandle,
    pub element_type: u8,
    pub topo_version: u32,
    pub indices: Vec<u32>,
}

pub struct ExecutionRuntimeState {
    node_selection_pool: HashMap<u32, SelectionValue>,
    op_plan_cache: HashMap<u32, OpPlan>,
    scene_entities: SceneEntityPool,
    current_object_handle: Option<ObjectHandle>,
    display_node: Option<NodeHandle>,
    display_revision: u64,
    pending_selection_pick: Option<PendingSelectionPick>,
    pending_box_pick: Option<PendingBoxPick>,
    node_state: HashMap<u32, HashMap<String, Vec<u8>>>,
    node_state_revision: HashMap<u32, u64>,
    node_exec_state: HashMap<u32, NodeExecState>,
    emitted_scene_revision: Option<u64>,
}

impl Default for ExecutionRuntimeState {
    fn default() -> Self {
        Self {
            node_selection_pool: HashMap::new(),
            op_plan_cache: HashMap::new(),
            scene_entities: SceneEntityPool::new(),
            current_object_handle: None,
            display_node: None,
            display_revision: 0,
            pending_selection_pick: None,
            pending_box_pick: None,
            node_state: HashMap::new(),
            node_state_revision: HashMap::new(),
            node_exec_state: HashMap::new(),
            emitted_scene_revision: None,
        }
    }
}

impl ExecutionRuntimeState {
    pub fn split_plugin_state_mut(
        &mut self,
    ) -> (
        &mut SceneEntityPool,
        &mut HashMap<u32, HashMap<String, Vec<u8>>>,
        &mut HashMap<u32, u64>,
    ) {
        (
            &mut self.scene_entities,
            &mut self.node_state,
            &mut self.node_state_revision,
        )
    }

    pub fn node_selection(&self, node_id: u32) -> Option<&SelectionValue> {
        self.node_selection_pool.get(&node_id)
    }

    pub fn set_node_selection(&mut self, node_id: u32, selection: SelectionValue) {
        self.node_selection_pool.insert(node_id, selection);
    }

    pub fn set_node_selection_data(&mut self, node_id: u32, element_type: u8, indices: Vec<u32>) {
        self.set_node_selection(
            node_id,
            SelectionValue {
                owner_mesh: MeshHandle(u32::MAX),
                element_type,
                topo_version: 0,
                indices,
            },
        );
    }

    pub fn node_selection_indices(&self, node_id: u32) -> Option<&[u32]> {
        self.node_selection_pool
            .get(&node_id)
            .map(|selection| selection.indices.as_slice())
    }

    pub fn node_selection_element_type(&self, node_id: u32) -> Option<u8> {
        self.node_selection_pool
            .get(&node_id)
            .map(|selection| selection.element_type)
    }

    pub fn selection_node_ids(&self) -> Vec<u32> {
        self.node_selection_pool.keys().copied().collect()
    }

    pub fn get_op_plan(&self, node_id: u32) -> Option<&OpPlan> {
        self.op_plan_cache.get(&node_id)
    }

    pub fn set_op_plan(&mut self, node_id: u32, plan: OpPlan) {
        self.op_plan_cache.insert(node_id, plan);
    }

    pub fn take_op_plan(&mut self, node_id: u32) -> Option<OpPlan> {
        self.op_plan_cache.remove(&node_id)
    }

    pub fn set_current_object_handle(&mut self, object_handle: Option<ObjectHandle>) {
        self.current_object_handle = object_handle;
    }

    pub fn current_object_handle(&self) -> Option<ObjectHandle> {
        self.current_object_handle
    }

    pub fn scene_entities(&self) -> &SceneEntityPool {
        &self.scene_entities
    }

    pub fn scene_entities_mut(&mut self) -> &mut SceneEntityPool {
        &mut self.scene_entities
    }

    pub fn set_display_node(&mut self, node_id: Option<NodeHandle>) {
        self.display_node = node_id;
        self.display_revision = self.display_revision.wrapping_add(1);
    }

    pub fn display_node(&self) -> Option<NodeHandle> {
        self.display_node
    }

    pub fn display_revision(&self) -> u64 {
        self.display_revision
    }

    pub fn sync_node_scene_output(&mut self, node_id: u32) {
        let node_id = NodeHandle(node_id);

        let binding = self.scene_entities.node_binding(node_id);

        let Some(binding) = binding else {
            return;
        };

        let Some(object) = binding.object else {
            return;
        };

        let Some(mesh) = binding.mesh else {
            return;
        };

        self.scene_entities_mut().add_mesh(object, mesh);

        let _ = self
            .scene_entities_mut()
            .set_display_mesh(object, Some(mesh));
    }

    pub fn sync_display_mesh_from_node(&mut self, tape: &Tape, resources: &ExecutionResources) {
        let Some(display_node) = self.display_node() else {
            return;
        };

        let Some(object_handle) = self.current_object_handle() else {
            return;
        };

        let Some(mesh_handle) = self.resolve_display_mesh(display_node, tape, resources) else {
            return;
        };

        let scene = self.scene_entities_mut();

        // The mesh may already be attached. That is fine.
        // What matters here is making it the displayed mesh.
        scene.add_mesh(object_handle, mesh_handle);

        let _ = scene.set_display_mesh(object_handle, Some(mesh_handle));
    }

    fn resolve_display_mesh(
        &self,
        node_id: NodeHandle,
        tape: &Tape,
        resources: &ExecutionResources,
    ) -> Option<MeshHandle> {
        let semantics = tape.node(node_id.0)?.view;

        match semantics.display {
            DisplayBinding::None => None,

            DisplayBinding::Output { port } => {
                self.resolve_display_output(node_id, port, tape, resources)
            }

            DisplayBinding::Input { port } => {
                self.resolve_display_input(node_id, port, tape, resources)
            }
        }
    }

    fn resolve_display_output(
        &self,
        node_id: NodeHandle,
        port: u32,
        tape: &Tape,
        resources: &ExecutionResources,
    ) -> Option<MeshHandle> {
        let output_slot = *tape.output_slots.get(&pack_node_port(node_id.0, port))? as usize;

        let reg = *tape.outputs.get(output_slot)?;

        match resources.values().get(reg as usize) {
            Some(PortRuntimeValue::Mesh(mesh)) => Some(*mesh),

            Some(PortRuntimeValue::Object(object)) => self.scene_entities.display_mesh(*object),

            Some(PortRuntimeValue::Selection) => self
                .node_selection(node_id.0)
                .map(|selection| selection.owner_mesh),

            Some(PortRuntimeValue::Collection(_)) => None,

            _ => {
                // Selection/source-proxy-style nodes may not expose
                // a concrete Selection runtime value.
                self.node_selection(node_id.0)
                    .map(|selection| selection.owner_mesh)
            }
        }
    }

    fn resolve_display_input(
        &self,
        node_id: NodeHandle,
        port: u32,
        tape: &Tape,
        resources: &ExecutionResources,
    ) -> Option<MeshHandle> {
        let slot = *tape.input_slots.get(&pack_node_port(node_id.0, port))? as usize;

        let reg = *tape.inputs.get(slot)?;

        match resources.values().get(reg as usize) {
            Some(PortRuntimeValue::Mesh(mesh)) => Some(*mesh),

            Some(PortRuntimeValue::Object(object)) => self.scene_entities.display_mesh(*object),

            Some(PortRuntimeValue::Selection) => self
                .node_selection(node_id.0)
                .map(|selection| selection.owner_mesh),

            _ => self
                .node_selection(node_id.0)
                .map(|selection| selection.owner_mesh),
        }
    }

    pub fn set_pending_selection_pick(&mut self, pick: PendingSelectionPick) {
        self.pending_selection_pick = Some(pick);
    }

    pub fn take_pending_selection_pick(&mut self) -> Option<PendingSelectionPick> {
        self.pending_selection_pick.take()
    }

    pub fn set_pending_box_pick(&mut self, pick: PendingBoxPick) {
        self.pending_box_pick = Some(pick);
    }

    pub fn take_pending_box_pick(&mut self) -> Option<PendingBoxPick> {
        self.pending_box_pick.take()
    }

    pub fn node_state_get(&self, node_id: u32, key: &str) -> Option<Vec<u8>> {
        self.node_state
            .get(&node_id)
            .and_then(|m| m.get(key).cloned())
    }

    pub fn node_state_set(&mut self, node_id: u32, key: String, value: Vec<u8>) {
        self.node_state
            .entry(node_id)
            .or_default()
            .insert(key, value);
        *self.node_state_revision.entry(node_id).or_insert(0) += 1;
    }

    pub fn node_state_revision(&self, node_id: u32) -> u64 {
        self.node_state_revision.get(&node_id).copied().unwrap_or(0)
    }

    pub fn node_revision(&self, node_id: u32) -> u64 {
        self.node_exec_state
            .get(&node_id)
            .map(|s| s.revision)
            .unwrap_or(0)
    }

    pub fn node_fingerprint(&self, node_id: u32) -> Option<u64> {
        self.node_exec_state.get(&node_id).map(|s| s.fingerprint)
    }

    pub fn commit_node_exec(&mut self, node_id: u32, fingerprint: u64, policy: ExecutionPolicy) {
        let entry = self
            .node_exec_state
            .entry(node_id)
            .or_insert(NodeExecState {
                fingerprint: 0,
                revision: 0,
            });

        match policy {
            ExecutionPolicy::Always => {
                entry.fingerprint = fingerprint;
                entry.revision = entry.revision.wrapping_add(1);
            }
            ExecutionPolicy::Incremental => {
                if entry.revision == 0 || entry.fingerprint != fingerprint {
                    entry.fingerprint = fingerprint;
                    entry.revision = entry.revision.wrapping_add(1);
                }
            }
        }
    }

    pub fn scene_revision(&self) -> u64 {
        self.scene_entities.revision()
    }

    pub fn scene_outliner_nodes(&self) -> Vec<SceneOutlinerNode> {
        self.scene_entities.outliner_nodes()
    }

    pub fn invalidate_execution(&mut self) {
        self.node_exec_state.clear();
    }

    pub fn take_scene_update(&mut self, pool: &MeshPool, force: bool) -> Option<SceneUpdate> {
        let revision = self.scene_entities.render_revision();

        if !force && self.emitted_scene_revision == Some(revision) {
            return None;
        }

        self.emitted_scene_revision = Some(revision);

        Some(SceneUpdate {
            revision,
            snapshot: self.scene_entities.build_scene_snapshot(pool),
        })
    }
}

pub struct ExecutionResources {
    values: ValueStore,
    mesh_pool: MeshPool,
    pending_gpu_meshes: HashSet<MeshHandle>,
    sent_mesh_revisions: HashMap<MeshHandle, SentMeshRevisions>,
}

impl Default for ExecutionResources {
    fn default() -> Self {
        Self {
            values: ValueStore::default(),
            mesh_pool: MeshPool::default(),
            pending_gpu_meshes: HashSet::new(),
            sent_mesh_revisions: HashMap::new(),
        }
    }
}

impl ExecutionResources {
    pub fn values(&self) -> &ValueStore {
        &self.values
    }

    pub fn values_mut(&mut self) -> &mut ValueStore {
        &mut self.values
    }

    pub fn mesh_pool(&self) -> &MeshPool {
        &self.mesh_pool
    }

    pub fn mesh_pool_mut(&mut self) -> &mut MeshPool {
        &mut self.mesh_pool
    }

    pub fn mark_gpu_mesh_pending(&mut self, handle: MeshHandle) {
        self.pending_gpu_meshes.insert(handle);
    }

    pub fn take_mesh_uploads(&mut self) -> Vec<MeshUpload> {
        let handles: Vec<MeshHandle> = self.pending_gpu_meshes.drain().collect();
        let mut uploads = Vec::with_capacity(handles.len());

        for handle in handles {
            let Some(mesh) = self.mesh_pool.get_mut(handle) else {
                continue;
            };

            mesh.prepare_for_upload();

            let sent = self.sent_mesh_revisions.entry(handle).or_default();

            if let Some(upload) = mesh.build_upload(handle, sent) {
                uploads.push(upload);
            }
        }

        uploads
    }
}

pub struct ExecutionState {
    resources: ExecutionResources,
    tape: Option<Tape>,
    patch_map: PatchMap,
    runtime: ExecutionRuntimeState,
}

impl Default for ExecutionState {
    fn default() -> Self {
        Self {
            resources: ExecutionResources::default(),
            tape: None,
            patch_map: HashMap::new(),
            runtime: ExecutionRuntimeState::default(),
        }
    }
}

impl ExecutionState {
    pub fn split_mut(
        &mut self,
    ) -> (
        &mut ExecutionResources,
        &mut Option<Tape>,
        &mut PatchMap,
        &mut ExecutionRuntimeState,
    ) {
        (
            &mut self.resources,
            &mut self.tape,
            &mut self.patch_map,
            &mut self.runtime,
        )
    }

    pub fn runtime(&self) -> &ExecutionRuntimeState {
        &self.runtime
    }

    pub fn runtime_mut(&mut self) -> &mut ExecutionRuntimeState {
        &mut self.runtime
    }

    pub fn resources(&self) -> &ExecutionResources {
        &self.resources
    }

    pub fn resources_mut(&mut self) -> &mut ExecutionResources {
        &mut self.resources
    }

    pub fn tape(&self) -> Option<&Tape> {
        self.tape.as_ref()
    }

    pub fn tape_mut(&mut self) -> Option<&mut Tape> {
        self.tape.as_mut()
    }

    pub fn set_tape(&mut self, tape: Tape) {
        self.tape = Some(tape);
    }

    pub fn take_tape(&mut self) -> Option<Tape> {
        self.tape.take()
    }

    pub fn patch_map(&self) -> &PatchMap {
        &self.patch_map
    }

    pub fn patch_map_mut(&mut self) -> &mut PatchMap {
        &mut self.patch_map
    }

    pub fn replace_compiled_artifacts(&mut self, tape: Tape, patch_map: PatchMap) {
        // Register values belong to the previous compiled tape.
        // Clear their contents without recreating the ValueStore.
        self.resources.values_mut().clear();

        // Force incremental nodes to execute against the new tape.
        self.runtime.invalidate_execution();

        // Preserve the actual mesh and scene allocations.
        self.tape = Some(tape);
        self.patch_map = patch_map;
    }

    pub fn clear_compiled_artifacts(&mut self) {
        self.tape = None;
        self.patch_map.clear();
    }
}
