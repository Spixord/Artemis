use crate::core::mesh::Mesh;
use crate::core::nodes::gpu::context::backend::GpuContext;
use crate::core::nodes::types::{DataType, DisplayBinding, OpPlan, ViewSemantics};
use crate::core::resources::pools::{MeshHandle, MeshPool};
use serde::{Deserialize, Serialize};
use std::cell::RefCell;
use std::collections::{BTreeMap, HashMap};
use std::ops::Range;
use std::rc::Rc;
use wasm_bindgen::JsValue;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum InputBindingKind {
    PatchScalar,
    PatchVec3,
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
    pub dtype: DataType,
    pub kind: InputBindingKind,
    pub needs_recompile: bool,
}

pub type PatchMap = HashMap<(u32, u32), PatchEntry>;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Tape {
    pub opcodes: Vec<u32>,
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
    mesh_handles: Vec<Option<MeshHandle>>,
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

#[derive(Clone, Debug)]
pub struct SelectionValue {
    pub owner_mesh: MeshHandle,
    pub element_type: u8,
    pub topo_version: u32,
    pub indices: Vec<u32>,
}

pub struct ExecutionRuntimeState {
    selection_pool: HashMap<u32, SelectionValue>,
    op_plan_cache: HashMap<u32, OpPlan>,
    node_to_object: HashMap<u32, u32>,
    object_to_node: HashMap<u32, u32>,
    next_object_handle: u32,
    current_object_handle: Option<u32>,
    display_node: Option<u32>,
    display_revision: u64,
    pending_selection_pick: Option<PendingSelectionPick>,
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
            selection_pool: HashMap::new(),
            op_plan_cache: HashMap::new(),
            node_to_object: HashMap::new(),
            object_to_node: HashMap::new(),
            next_object_handle: 1,
            current_object_handle: Some(u32::MAX),
            display_node: None,
            display_revision: 0,
            pending_selection_pick: None,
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
        Self {
            mesh_handles: Vec::new(),
        }
    }

    pub fn get_or_create_mesh(&mut self, reg_index: usize, mesh_pool: &mut MeshPool) -> MeshHandle {
        if self.mesh_handles.len() <= reg_index {
            self.mesh_handles.resize(reg_index + 1, None);
        }

        if let Some(handle) = self.mesh_handles[reg_index] {
            handle
        } else {
            let handle = mesh_pool.insert(Mesh::new());
            self.mesh_handles[reg_index] = Some(handle);
            handle
        }
    }

    pub fn resolve_mesh(&self, reg_index: usize) -> Option<MeshHandle> {
        self.mesh_handles.get(reg_index)?.as_ref().copied()
    }

    pub fn set_mesh_handle(&mut self, reg_index: usize, handle: MeshHandle) {
        if self.mesh_handles.len() <= reg_index {
            self.mesh_handles.resize(reg_index + 1, None);
        }
        self.mesh_handles[reg_index] = Some(handle);
    }

    pub fn iter_mesh_handles(&self) -> impl Iterator<Item = MeshHandle> + '_ {
        self.mesh_handles.iter().filter_map(|m| *m)
    }
}

fn pack_node_port(node_id: u32, port: u32) -> u64 {
    ((node_id as u64) << 32) | port as u64
}

#[allow(dead_code)]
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

    pub fn resources(&self) -> &ExecutionResources {
        &self.resources
    }

    pub fn tape(&self) -> Option<&Tape> {
        self.tape.as_ref()
    }

    pub fn patch_map(&self) -> &PatchMap {
        &self.patch_map
    }

    pub fn runtime(&self) -> Rc<RefCell<ExecutionRuntimeState>> {
        self.runtime.clone()
    }

    pub fn resources_mut(&mut self) -> &mut ExecutionResources {
        &mut self.resources
    }

    pub fn tape_mut(&mut self) -> &mut Option<Tape> {
        &mut self.tape
    }

    pub fn patch_map_mut(&mut self) -> &mut PatchMap {
        &mut self.patch_map
    }

    fn resolve_binding(
        &self,
        tape: &Tape,
        node_id: u32,
        binding: DisplayBinding,
    ) -> Option<MeshHandle> {
        match binding {
            DisplayBinding::None => None,

            DisplayBinding::Input { port } => {
                let slot = *tape.input_slots.get(&pack_node_port(node_id, port))? as usize;
                let reg = *tape.inputs.get(slot)? as usize;
                self.resources.values().resolve_mesh(reg)
            }

            DisplayBinding::Output { port } => {
                let slot = *tape.output_slots.get(&pack_node_port(node_id, port))? as usize;
                let reg = *tape.outputs.get(slot)? as usize;
                self.resources.values().resolve_mesh(reg)
            }
        }
    }

    pub fn display_mesh_handle(&self) -> Option<MeshHandle> {
        let node_id = self.runtime.borrow().display_node()?;
        let tape = self.tape.as_ref()?;
        let view = tape.view_semantics.get(&node_id)?;
        self.resolve_binding(tape, node_id, view.display)
    }

    pub fn overlay_mesh_handle(&self) -> Option<MeshHandle> {
        let node_id = self.runtime.borrow().display_node()?;
        let tape = self.tape.as_ref()?;
        let view = tape.view_semantics.get(&node_id)?;
        self.resolve_binding(tape, node_id, view.overlay)
    }

    pub fn is_display_node_pickable(&self) -> bool {
        let node_id = match self.runtime.borrow().display_node() {
            Some(id) => id,
            None => return false,
        };
        self.tape
            .as_ref()
            .and_then(|t| t.view_semantics.get(&node_id))
            .map(|v| v.pickable)
            .unwrap_or(false)
    }
}

#[allow(dead_code)]
impl ExecutionRuntimeState {
    pub fn selection(&self, reg_index: u32) -> Option<&SelectionValue> {
        self.selection_pool.get(&reg_index)
    }

    pub fn set_selection(&mut self, reg_index: u32, selection: SelectionValue) {
        self.selection_pool.insert(reg_index, selection);
    }

    pub fn clear_selection(&mut self, reg_index: u32) {
        self.selection_pool.remove(&reg_index);
    }

    pub fn clear_all_selections(&mut self) {
        self.selection_pool.clear();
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

    pub fn invalidate_op_plan(&mut self, node_id: u32) {
        self.op_plan_cache.remove(&node_id);
    }

    pub fn ensure_object_handle_for_node(&mut self, node_id: u32) -> u32 {
        if let Some(h) = self.node_to_object.get(&node_id).copied() {
            return h;
        }

        let h = self.next_object_handle;
        self.next_object_handle = self.next_object_handle.wrapping_add(1);
        if self.next_object_handle == 0 {
            self.next_object_handle = 1;
        }

        self.node_to_object.insert(node_id, h);
        self.object_to_node.insert(h, node_id);
        h
    }

    pub fn set_current_object_handle(&mut self, object_handle: Option<u32>) {
        self.current_object_handle = object_handle;
    }

    pub fn current_object_handle(&self) -> Option<u32> {
        self.current_object_handle
    }

    pub fn node_for_object(&self, object_handle: u32) -> Option<u32> {
        self.object_to_node.get(&object_handle).copied()
    }

    pub fn object_for_node(&self, node_id: u32) -> Option<u32> {
        self.node_to_object.get(&node_id).copied()
    }

    pub fn set_display_node(&mut self, node_id: Option<u32>) {
        self.display_node = node_id;
        self.display_revision = self.display_revision.wrapping_add(1);
    }

    pub fn display_node(&self) -> Option<u32> {
        self.display_node
    }

    pub fn clear_display_node(&mut self) {
        self.display_node = None;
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

    pub fn ensure_mesh_for_register(&mut self, reg: usize) -> MeshHandle {
        let values = &mut self.values;
        let pool = &mut self.mesh_pool;
        values.get_or_create_mesh(reg, pool)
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

        for handle in self.values.iter_mesh_handles() {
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
        for handle in self.values.iter_mesh_handles() {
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
