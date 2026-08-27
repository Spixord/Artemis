use crate::core::nodes::gpu::context::backend::GpuContext;
use crate::core::nodes::types::{GeometryRequirements, OpCode, OpPlan};
use crate::core::resources::pools::MeshPool;
use crate::core::resources::scene_object::{
    MeshBatchRecord, SceneObject, SceneObjectPool, SceneObjectRecord, SceneSnapshot,
};
use artemis_plugin_api::{ExecutionPolicy, MeshHandle, PortRuntimeValue};
use artemis_plugin_api::{ObjectHandle, PortDataType, ViewSemantics};
use serde::{Deserialize, Serialize};
use std::cell::RefCell;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::ops::Range;
use std::rc::Rc;
use wasm_bindgen::JsValue;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum OpSource {
    Core(OpCode),
    Plugin { opcode: u32 },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum InputBindingKind {
    PatchScalar,
    PatchVec3,
    PatchString,
    CompileTimeConst, // baked into tape.constants
    ConnectedMesh,
    ConnectedSelection,
    RecompileNeeded, // topology/resource shape change
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum ExecKind {
    Cpu,
    Gpu,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CompiledSegment {
    pub node_id: u32,
    pub kind: ExecKind,
    pub op_range: Range<u32>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct PatchEntry {
    pub slot: usize,
    pub width: usize,
    pub dtype: PortDataType,
    pub kind: InputBindingKind,
    pub needs_recompile: bool,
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

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Tape {
    pub opcodes: Vec<u32>,
    pub op_sources: Vec<OpSource>,
    pub input_base: Vec<u32>,
    pub output_base: Vec<u32>,
    pub inputs: Vec<u32>,
    pub outputs: Vec<u32>,
    pub segments: Vec<CompiledSegment>,
    pub constants: Vec<u8>,
    pub metadata: Vec<Option<serde_json::Value>>,
    pub output_owner: Vec<u32>,
    pub op_node_owner: Vec<u32>,
    pub node_op_ranges: BTreeMap<u32, Range<u32>>,
    pub view_semantics: BTreeMap<u32, ViewSemantics>,
    pub input_slots: BTreeMap<u64, u32>,
    pub output_slots: BTreeMap<u64, u32>,
    pub node_order: Vec<u32>,
    pub node_exec_policy: BTreeMap<u32, ExecutionPolicy>,
    pub node_input_fingerprints: BTreeMap<u32, Vec<NodeInputFingerprint>>,
    pub node_geometry_requirements: BTreeMap<u32, GeometryRequirements>,
    pub output_reg_owner: BTreeMap<u32, u32>,
}

pub struct ValueStore {
    slots: Vec<Option<PortRuntimeValue>>,
}

pub struct ExecutionContext<'a> {
    pub gpu: Option<&'a mut GpuContext>,
}

pub struct ExecutionState {
    resources: ExecutionResources,
    tape: Option<Tape>,
    patch_map: PatchMap,
    runtime: Rc<RefCell<ExecutionRuntimeState>>,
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

#[derive(Clone, Debug)]
pub struct SelectionValue {
    pub owner_mesh: MeshHandle,
    pub element_type: u8,
    pub topo_version: u32,
    pub indices: Vec<u32>,
}

pub struct ExecutionRuntimeState {
    node_selection_pool: HashMap<u32, SelectionValue>,
    op_plan_cache: HashMap<u32, OpPlan>,
    node_to_object: HashMap<u32, ObjectHandle>,
    object_to_node: HashMap<ObjectHandle, u32>,
    node_to_mesh: HashMap<u32, MeshHandle>,
    display_mesh_by_object: HashMap<ObjectHandle, MeshHandle>,
    scene_objects: SceneObjectPool,
    next_object_handle: u32,
    current_object_handle: Option<ObjectHandle>,
    display_node: Option<u32>,
    display_revision: u64,
    pending_selection_pick: Option<PendingSelectionPick>,
    pending_box_pick: Option<PendingBoxPick>,
    node_state: HashMap<u32, HashMap<String, Vec<u8>>>,
    node_state_revision: HashMap<u32, u64>,
    node_exec_state: HashMap<u32, NodeExecState>,
}

pub struct ExecutionResources {
    values: ValueStore,
    mesh_pool: MeshPool,
    pending_gpu_meshes: HashSet<MeshHandle>,
}

impl Default for ValueStore {
    fn default() -> Self {
        Self::new()
    }
}

impl Default for ExecutionState {
    fn default() -> Self {
        Self {
            resources: ExecutionResources::default(),
            tape: None,
            patch_map: HashMap::new(),
            runtime: Rc::new(RefCell::new(ExecutionRuntimeState::default())),
        }
    }
}

impl Default for ExecutionRuntimeState {
    fn default() -> Self {
        Self {
            node_selection_pool: HashMap::new(),
            op_plan_cache: HashMap::new(),
            node_to_object: HashMap::new(),
            object_to_node: HashMap::new(),
            node_to_mesh: HashMap::new(),
            display_mesh_by_object: HashMap::new(),
            scene_objects: SceneObjectPool::default(),
            next_object_handle: 1,
            current_object_handle: None,
            display_node: None,
            display_revision: 0,
            pending_selection_pick: None,
            pending_box_pick: None,
            node_state: HashMap::new(),
            node_state_revision: HashMap::new(),
            node_exec_state: HashMap::new(),
        }
    }
}

impl Default for ExecutionResources {
    fn default() -> Self {
        Self {
            values: ValueStore::default(),
            mesh_pool: MeshPool::default(),
            pending_gpu_meshes: HashSet::new(),
        }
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
}

impl ExecutionState {
    pub fn split_mut(
        &mut self,
    ) -> (
        &mut ExecutionResources,
        &mut Option<Tape>,
        &mut PatchMap,
        Rc<RefCell<ExecutionRuntimeState>>,
    ) {
        (
            &mut self.resources,
            &mut self.tape,
            &mut self.patch_map,
            self.runtime.clone(),
        )
    }

    pub fn runtime(&self) -> Rc<RefCell<ExecutionRuntimeState>> {
        self.runtime.clone()
    }

    pub fn resources(&self) -> &ExecutionResources {
        &self.resources
    }
}

impl ExecutionRuntimeState {
    pub fn node_selection(&self, node_id: u32) -> Option<&SelectionValue> {
        self.node_selection_pool.get(&node_id)
    }

    pub fn set_node_selection(&mut self, node_id: u32, selection: SelectionValue) {
        self.node_selection_pool.insert(node_id, selection);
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

    pub fn ensure_object_handle_for_node(&mut self, node_id: u32) -> ObjectHandle {
        if let Some(object_handle) = self.node_to_object.get(&node_id).copied() {
            return object_handle;
        }

        let object_handle = ObjectHandle(self.next_object_handle);
        self.next_object_handle = self.next_object_handle.wrapping_add(1);
        if self.next_object_handle == 0 {
            self.next_object_handle = 1;
        }

        self.node_to_object.insert(node_id, object_handle);
        self.object_to_node.insert(object_handle, node_id);
        self.scene_objects
            .insert(object_handle, SceneObject::default());
        object_handle
    }

    pub fn set_current_object_handle(&mut self, object_handle: Option<ObjectHandle>) {
        self.current_object_handle = object_handle;
    }

    pub fn current_object_handle(&self) -> Option<ObjectHandle> {
        self.current_object_handle
    }

    pub fn node_for_object(&self, object_handle: ObjectHandle) -> Option<u32> {
        self.object_to_node.get(&object_handle).copied()
    }

    pub fn object_for_node(&self, node_id: u32) -> Option<ObjectHandle> {
        self.node_to_object.get(&node_id).copied()
    }

    pub fn mesh_for_node(&self, node_id: u32) -> Option<MeshHandle> {
        self.node_to_mesh.get(&node_id).copied()
    }

    pub fn set_mesh_for_node(&mut self, node_id: u32, mesh_handle: MeshHandle) {
        self.node_to_mesh.insert(node_id, mesh_handle);
    }

    pub fn display_mesh_for_object(&self, object_handle: ObjectHandle) -> Option<MeshHandle> {
        self.display_mesh_by_object.get(&object_handle).copied()
    }

    pub fn display_mesh_handles(&self) -> Vec<MeshHandle> {
        self.display_mesh_by_object
            .values()
            .copied()
            .collect::<HashSet<_>>()
            .into_iter()
            .collect()
    }

    pub fn set_display_mesh_for_object(
        &mut self,
        object_handle: ObjectHandle,
        mesh_handle: MeshHandle,
    ) {
        self.display_mesh_by_object
            .insert(object_handle, mesh_handle);
    }

    pub fn scene_objects_mut(&mut self) -> &mut SceneObjectPool {
        &mut self.scene_objects
    }

    pub fn build_scene_snapshot(&self, mesh_pool: &MeshPool) -> SceneSnapshot {
        let mut groups: BTreeMap<u32, Vec<ObjectHandle>> = BTreeMap::new();

        for (&object_handle, mesh_handle) in &self.display_mesh_by_object {
            let Some(scene_obj) = self.scene_objects.get(object_handle) else {
                continue;
            };
            if !scene_obj.visible {
                continue;
            }
            groups.entry(mesh_handle.0).or_default().push(object_handle);
        }

        let mut objects = Vec::new();
        let mut transforms = Vec::new();
        let mut batches = Vec::new();

        for (mesh_id, mut handles) in groups {
            handles.sort_by_key(|h| h.0);

            let first_instance = objects.len() as u32;

            let Some(mesh) = mesh_pool.get(MeshHandle(mesh_id)) else {
                continue;
            };

            let index_count = mesh.indices().len() as u32;
            let first_index = 0u32;
            let base_vertex = 0i32;

            for object_handle in handles {
                let Some(scene_obj) = self.scene_objects.get(object_handle) else {
                    continue;
                };

                let Some(&mesh_handle) = self.display_mesh_by_object.get(&object_handle) else {
                    continue;
                };

                let transform_index = transforms.len() as u32;
                transforms.push(
                    self.scene_objects
                        .world_matrix(object_handle)
                        .to_cols_array(),
                );

                objects.push(SceneObjectRecord {
                    object_id: object_handle.0,
                    mesh_id: mesh_handle.0,
                    transform_index,
                    material_index: scene_obj.material_index,
                });
            }

            let instance_count = objects.len() as u32 - first_instance;

            batches.push(MeshBatchRecord {
                mesh_id,
                first_instance,
                instance_count,
                index_count,
                first_index,
                base_vertex,
                _pad0: 0,
            });
        }

        SceneSnapshot {
            objects,
            transforms,
            batches,
        }
    }

    pub fn set_display_node(&mut self, node_id: Option<u32>) {
        self.display_node = node_id;
        self.display_revision = self.display_revision.wrapping_add(1);
    }

    pub fn display_node(&self) -> Option<u32> {
        self.display_node
    }

    pub fn display_revision(&self) -> u64 {
        self.display_revision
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

    pub fn clear_graph_exec_state(&mut self) {
        self.node_state.clear();
        self.node_state_revision.clear();
        self.node_exec_state.clear();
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
}

#[allow(dead_code)]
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

    pub fn mesh_handles(&self) -> Vec<MeshHandle> {
        self.values
            .slots
            .iter()
            .filter_map(|slot| match slot {
                Some(PortRuntimeValue::Mesh(h)) => Some(*h),
                _ => None,
            })
            .collect()
    }

    pub fn mark_gpu_mesh_pending(&mut self, handle: MeshHandle) {
        self.pending_gpu_meshes.insert(handle);
    }

    pub fn drain_gpu_meshes(&mut self) -> impl Iterator<Item = MeshHandle> + '_ {
        self.pending_gpu_meshes.drain()
    }

    pub fn rebuild_all_overlays(
        &mut self,
        viewport_id: u32,
        gpu: &mut GpuContext,
        mesh_handles: &[MeshHandle],
    ) -> Result<(), JsValue> {
        let (camera_layout, sample_count, swapchain_format) = {
            let viewport = gpu.viewport_ref(viewport_id)?;
            (
                viewport.camera_layout().clone(),
                viewport.sample_count(),
                viewport
                    .swapchain_format()
                    .cloned()
                    .ok_or_else(|| JsValue::from_str("viewport swapchain format missing"))?,
            )
        };

        for &handle in mesh_handles {
            let Some(mesh) = self.mesh_pool.get_mut(handle) else {
                continue;
            };

            gpu.rebuild_overlay(
                &camera_layout,
                sample_count,
                &swapchain_format,
                handle.0,
                mesh,
            );
        }

        Ok(())
    }

    pub fn synchronize_gpu_meshes(&mut self, gpu: &mut GpuContext) {
        let handles: Vec<MeshHandle> = self.drain_gpu_meshes().collect();

        for handle in handles {
            let Some(mesh) = self.mesh_pool.get_mut(handle) else {
                continue;
            };

            if mesh.positions().is_empty() {
                continue;
            }

            if let Err(error) = gpu.upload_mesh(handle, mesh) {
                web_sys::console::error_1(
                    &format!(
                        "GPU mesh synchronization failed for mesh {}: {:?}",
                        handle.0, error
                    )
                    .into(),
                );
            }
        }
    }
}
