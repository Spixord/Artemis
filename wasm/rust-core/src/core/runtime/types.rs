use crate::core::mesh::Mesh;
use crate::core::nodes::gpu::backend::GpuContext;
use crate::core::nodes::types::DataType;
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
}

#[derive(Debug)]
pub enum SelectionSource {
    Baked(Vec<u32>),
    Register(u32),
}

pub struct ValueStore {
    pub meshes: Vec<Option<MeshHandle>>,
}

impl ValueStore {
    pub fn new() -> Self {
        Self { meshes: Vec::new() }
    }

    pub fn get_or_create_mesh(&mut self, reg_index: usize, pool: &mut MeshPool) -> MeshHandle {
        if self.meshes.len() <= reg_index {
            self.meshes.resize(reg_index + 1, None);
        }

        if let Some(handle) = self.meshes[reg_index] {
            handle
        } else {
            let handle = pool.insert(Mesh::new());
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
}

impl Default for ValueStore {
    fn default() -> Self {
        Self::new()
    }
}

pub struct ExecutionContext<'a> {
    pub meshes: &'a mut MeshPool,
    pub gpu: Option<&'a mut GpuContext>,
    pub selection_pool: Vec<Option<Vec<u32>>>,
    pub source_mesh_handle: Option<u32>,
    pub pending_selection: Option<(Vec<u32>, u8)>,
    pub active_output_handle: Option<u32>,
}

impl<'a> ExecutionContext<'a> {
    pub fn get_selection(&self, register: u32) -> Option<&Vec<u32>> {
        self.selection_pool.get(register as usize)?.as_ref()
    }

    pub fn set_selection(&mut self, register: u32, indices: Vec<u32>) {
        let idx = register as usize;
        if self.selection_pool.len() <= idx {
            self.selection_pool.resize(idx + 1, None);
        }
        self.selection_pool[idx] = Some(indices);
    }
}

pub struct ExecutionState {
    resources: ExecutionResources,
    pub(crate) mapping: ExecutionMapping,
    tape: Option<Tape>,
    patch_map: PatchMap,
    pub source_mesh_handle: Option<u32>,
    pub pending_selection: Option<(Vec<u32>, u8)>,
    pub active_output_handle: Option<u32>,
}

pub struct ExecutionResources {
    pub(crate) values: ValueStore,
    pub(crate) mesh_pool: MeshPool,
}

pub struct ExecutionMapping {
    pub(crate) mesh_to_node: HashMap<u32, u32>,
    pub(crate) node_to_mesh: HashMap<u32, u32>,
}

impl Default for ExecutionResources {
    fn default() -> Self {
        Self {
            values: ValueStore::default(),
            mesh_pool: MeshPool::default(),
        }
    }
}

impl Default for ExecutionMapping {
    fn default() -> Self {
        Self {
            mesh_to_node: HashMap::new(),
            node_to_mesh: HashMap::new(),
        }
    }
}

impl Default for ExecutionState {
    fn default() -> Self {
        Self {
            resources: ExecutionResources::default(),
            mapping: ExecutionMapping::default(),
            tape: None,
            patch_map: HashMap::new(),
            source_mesh_handle: None,
            pending_selection: None,
            active_output_handle: None,
        }
    }
}

impl ExecutionState {
    pub fn split_mut(
        &mut self,
    ) -> (
        &mut ExecutionResources,
        &mut ExecutionMapping,
        &mut Option<Tape>,
        &mut PatchMap,
    ) {
        (
            &mut self.resources,
            &mut self.mapping,
            &mut self.tape,
            &mut self.patch_map,
        )
    }
}
