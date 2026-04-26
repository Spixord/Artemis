use crate::core::mesh::Mesh;
use crate::core::nodes::gpu::context::backend::GpuContext;
use crate::core::nodes::types::{DataType, OpPlan};
use crate::core::resources::pools::{MeshHandle, MeshPool};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::ops::Range;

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
    pub output_owner: Vec<u32>,
    pub op_node_owner: Vec<u32>,
}

pub struct ValueStore {
    meshes: Vec<Option<MeshHandle>>,
}

impl ValueStore {
    pub fn new() -> Self {
        Self { meshes: Vec::new() }
    }

    pub fn get_or_create_mesh(&mut self, reg_index: usize, mesh_pool: &mut MeshPool) -> MeshHandle {
        if self.meshes.len() <= reg_index {
            self.meshes.resize(reg_index + 1, None);
        }

        if let Some(handle) = self.meshes[reg_index] {
            handle
        } else {
            let handle = mesh_pool.insert(Mesh::new());
            self.meshes[reg_index] = Some(handle);
            handle
        }
    }

    pub fn resolve_mesh(&self, reg_index: usize) -> Option<MeshHandle> {
        self.meshes.get(reg_index)?.as_ref().copied()
    }

    pub fn set_handle(&mut self, reg_index: usize, handle: MeshHandle) {
        if self.meshes.len() <= reg_index {
            self.meshes.resize(reg_index + 1, None);
        }
        self.meshes[reg_index] = Some(handle);
    }

    pub fn iter_handles(&self) -> impl Iterator<Item = MeshHandle> + '_ {
        self.meshes.iter().filter_map(|m| *m)
    }
}

impl Default for ValueStore {
    fn default() -> Self {
        Self::new()
    }
}

pub struct ExecutionContext<'a> {
    pub gpu: Option<&'a mut GpuContext>,
}

pub struct ExecutionState {
    resources: ExecutionResources,
    tape: Option<Tape>,
    patch_map: PatchMap,
    runtime: ExecutionRuntimeState,
}

pub struct ExecutionRuntimeState {
    source_mesh_handle: Option<u32>,
    active_output_handle: Option<u32>,
    display_node_id: Option<u32>,
    display_revision: u64,
    selection_pool: HashMap<u32, Vec<u32>>,
    selection_revision: u64,
    op_plan_cache: HashMap<u32, OpPlan>,
    pinned_node_mesh: HashMap<u32, u32>,
    pinned_mesh_node: HashMap<u32, u32>,
}

pub struct ExecutionResources {
    values: ValueStore,
    mesh_pool: MeshPool,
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

impl Default for ExecutionRuntimeState {
    fn default() -> Self {
        Self {
            source_mesh_handle: None,
            active_output_handle: None,
            display_node_id: None,
            display_revision: 0,
            selection_pool: HashMap::new(),
            selection_revision: 0,
            op_plan_cache: HashMap::new(),
            pinned_node_mesh: HashMap::new(),
            pinned_mesh_node: HashMap::new(),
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

#[allow(dead_code)]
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

    pub fn resources(&self) -> &ExecutionResources {
        &self.resources
    }

    pub fn tape(&self) -> Option<&Tape> {
        self.tape.as_ref()
    }

    pub fn patch_map(&self) -> &PatchMap {
        &self.patch_map
    }

    pub fn runtime(&self) -> &ExecutionRuntimeState {
        &self.runtime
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

    pub fn runtime_mut(&mut self) -> &mut ExecutionRuntimeState {
        &mut self.runtime
    }
}

#[allow(dead_code)]
impl ExecutionRuntimeState {
    pub fn set_source_mesh_handle(&mut self, handle: Option<u32>) {
        self.source_mesh_handle = handle;
    }

    pub fn source_mesh_handle(&self) -> Option<u32> {
        self.source_mesh_handle
    }

    pub fn set_active_output_handle(&mut self, handle: Option<u32>) {
        self.active_output_handle = handle;
    }

    pub fn active_output_handle(&self) -> Option<u32> {
        self.active_output_handle
    }

    pub fn clear_active_output_handle(&mut self) {
        self.active_output_handle = None;
    }

    pub fn display_node_id(&self) -> Option<u32> {
        self.display_node_id
    }

    pub fn display_revision(&self) -> u64 {
        self.display_revision
    }

    pub fn set_display_node_id(&mut self, node_id: Option<u32>) {
        self.display_node_id = node_id;
        self.display_revision = self.display_revision.wrapping_add(1);
        self.active_output_handle = None;
    }

    pub fn clear_display_node_id(&mut self) {
        self.set_display_node_id(None);
    }

    pub fn selection_revision(&self) -> u64 {
        self.selection_revision
    }

    pub fn selection(&self, node_id: u32) -> Option<&Vec<u32>> {
        self.selection_pool.get(&node_id)
    }

    pub fn set_selection(&mut self, node_id: u32, indices: Vec<u32>) {
        self.selection_pool.insert(node_id, indices);
        self.selection_revision = self.selection_revision.wrapping_add(1);
    }

    pub fn clear_selection(&mut self, node_id: u32) {
        self.selection_pool.remove(&node_id);
        self.selection_revision = self.selection_revision.wrapping_add(1);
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

    pub fn pin_node_mesh(&mut self, node_id: u32, mesh_handle: u32) {
        if let Some(old_mesh) = self.pinned_node_mesh.insert(node_id, mesh_handle) {
            self.pinned_mesh_node.remove(&old_mesh);
        }

        if let Some(old_node) = self.pinned_mesh_node.insert(mesh_handle, node_id) {
            self.pinned_node_mesh.remove(&old_node);
        }
    }

    pub fn unpin_node_mesh(&mut self, node_id: u32) {
        if let Some(mesh) = self.pinned_node_mesh.remove(&node_id) {
            self.pinned_mesh_node.remove(&mesh);
        }
    }

    pub fn pinned_mesh_for_node(&self, node_id: u32) -> Option<u32> {
        self.pinned_node_mesh.get(&node_id).copied()
    }

    pub fn pinned_node_for_mesh(&self, mesh_handle: u32) -> Option<u32> {
        self.pinned_mesh_node.get(&mesh_handle).copied()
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

    pub fn rebuild_all_overlays(&mut self, gpu: &mut GpuContext) {
        for handle in self.values.iter_handles() {
            if let Some(mesh) = self.mesh_pool.get_mut(handle) {
                gpu.rebuild_overlay(handle.0, mesh);
            }
        }
    }

    pub fn upload_dirty_meshes(&mut self, gpu: &mut GpuContext) {
        for handle in self.values.iter_handles() {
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
