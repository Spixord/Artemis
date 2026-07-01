use crate::core::nodes::gpu::context::backend::GpuContext;
use crate::core::nodes::types::{OpCode, OpPlan};
use crate::core::resources::pools::MeshPool;
use crate::core::resources::scene_object::{SceneObject, SceneObjectPool};
use artemis_plugin_api::{DisplayBinding, ObjectHandle, PortDataType, ViewSemantics};
use artemis_plugin_api::{MeshHandle, PortRuntimeValue};
use serde::{Deserialize, Serialize};
use std::cell::RefCell;
use std::collections::{BTreeMap, HashMap};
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
}

pub struct ExecutionResources {
    values: ValueStore,
    mesh_pool: MeshPool,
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
        }
    }
}

impl Default for ExecutionResources {
    fn default() -> Self {
        Self {
            values: ValueStore::default(),
            mesh_pool: MeshPool::default(),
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

fn pack_node_port(node_id: u32, port: u32) -> u64 {
    ((node_id as u64) << 32) | port as u64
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

    fn resolve_binding(
        &self,
        tape: &Tape,
        node_id: u32,
        binding: DisplayBinding,
    ) -> Option<MeshHandle> {
        let reg = match binding {
            DisplayBinding::None => return None,

            DisplayBinding::Input { port } => {
                let slot = *tape.input_slots.get(&pack_node_port(node_id, port))? as usize;
                *tape.inputs.get(slot)? as usize
            }

            DisplayBinding::Output { port } => {
                let slot = *tape.output_slots.get(&pack_node_port(node_id, port))? as usize;
                *tape.outputs.get(slot)? as usize
            }
        };

        match self.resources.values().get(reg) {
            Some(PortRuntimeValue::Mesh(h)) => Some(*h),
            _ => None,
        }
    }

    pub fn display_mesh_handle(&self) -> Option<MeshHandle> {
        let node_id = self.runtime.borrow().display_node()?;
        let tape = self.tape.as_ref()?;
        let view = tape.view_semantics.get(&node_id)?;
        self.resolve_binding(tape, node_id, view.display)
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

    pub fn set_display_mesh_for_object(
        &mut self,
        object_handle: ObjectHandle,
        mesh_handle: MeshHandle,
    ) {
        self.display_mesh_by_object
            .insert(object_handle, mesh_handle);
    }

    pub fn scene_objects(&self) -> &SceneObjectPool {
        &self.scene_objects
    }

    pub fn scene_objects_mut(&mut self) -> &mut SceneObjectPool {
        &mut self.scene_objects
    }

    pub fn reset_all_object_transforms(&mut self) {
        self.scene_objects.reset_all_transforms();
    }

    pub fn draw_items(&self) -> Vec<(ObjectHandle, MeshHandle, [f32; 16])> {
        self.display_mesh_by_object
            .iter()
            .filter_map(|(&object_handle, &mesh_handle)| {
                let obj = self.scene_objects.get(object_handle)?;
                if !obj.visible {
                    return None;
                }

                Some((
                    object_handle,
                    mesh_handle,
                    self.scene_objects
                        .world_matrix(object_handle)
                        .to_cols_array(),
                ))
            })
            .collect()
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

    pub fn rebuild_all_overlays(
        &mut self,
        viewport_id: u32,
        gpu: &mut GpuContext,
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

        let handles = self.mesh_handles();
        for handle in handles {
            if let Some(mesh) = self.mesh_pool.get_mut(handle) {
                gpu.rebuild_overlay(
                    &camera_layout,
                    sample_count,
                    &swapchain_format,
                    handle.0,
                    mesh,
                );
            }
        }

        Ok(())
    }

    pub fn upload_dirty_meshes(&mut self, gpu: &mut GpuContext) {
        let handles = self.mesh_handles();
        for handle in handles {
            if let Some(mesh) = self.mesh_pool.get_mut(handle) {
                if !mesh.positions().is_empty() {
                    if let Err(e) = gpu.upload_cpu_mesh(handle, mesh) {
                        web_sys::console::error_1(&e);
                    }
                }
            }
        }
    }
}
