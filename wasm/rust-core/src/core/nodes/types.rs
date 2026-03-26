use crate::core::mesh::Mesh;
use crate::core::nodes::gpu::backend::GpuContext;
use crate::core::resources::pools::{MeshHandle, MeshPool};
use serde::{Deserialize, Serialize};
use std::ops::Range;

#[derive(Debug, Serialize, Deserialize, Clone, Copy, Hash, PartialEq, Eq)]
pub struct DomainId(pub u32);

#[derive(Debug, Serialize, Deserialize, Clone, Copy, Hash, PartialEq, Eq)]
pub struct CategoryId(pub u32);

#[derive(Debug, Serialize, Deserialize, Clone, Copy, Hash, PartialEq, Eq)]
pub struct NodeId(pub u32);

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct DomainDef {
    pub id: DomainId,
    pub name: &'static str,
    pub description: &'static str,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct CategoryDef {
    pub id: CategoryId,
    pub domain: DomainId,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub parents: Vec<CategoryId>,
    pub name: &'static str,
    pub description: &'static str,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct NodeMetadata {
    pub label: &'static str,
    pub description: &'static str,
    pub category: CategoryId,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct NodeSignature {
    pub inputs: Vec<InputPort>,
    pub outputs: Vec<OutputPort>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub enum DataType {
    Bool,
    Int,
    Float,
    Vec3,
    Mesh,
    Selection,
}

impl DataType {
    pub const fn slot_width(&self) -> usize {
        match self {
            DataType::Selection => 2,
            _ => 1,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub enum DefaultValue {
    Bool(bool),
    Int(i32),
    Float(f32),
    Vec3([f32; 3]),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum InputWidget {
    Text,
    Select,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct SelectOption {
    pub value: i32,
    pub label: &'static str,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct InputPort {
    pub name: &'static str,
    pub data_type: DataType,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub default: Option<DefaultValue>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub widget: Option<InputWidget>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub options: Option<Vec<SelectOption>>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct OutputPort {
    pub name: &'static str,
    pub data_type: DataType,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Hash)]
#[repr(u32)]
pub enum OpCode {
    GenerateCube = 0,
    SelectElements = 1,
    CopyMeshHandle = 2,
}

impl TryFrom<u32> for OpCode {
    type Error = ();

    fn try_from(v: u32) -> Result<Self, Self::Error> {
        match v {
            0 => Ok(OpCode::GenerateCube),
            1 => Ok(OpCode::SelectElements),
            2 => Ok(OpCode::CopyMeshHandle),
            _ => Err(()),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct OpTemplate {
    pub op: OpCode,
    pub inputs: &'static [u32],
    pub outputs: &'static [u32],
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct NodeDef {
    pub id: NodeId,
    pub metadata: NodeMetadata,
    pub signature: NodeSignature,
    pub lowering: &'static [OpTemplate],
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum ExecSegment {
    Cpu { range: Range<u32> },
    Gpu { range: Range<u32> },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NodeSegment {
    pub node_id: u32,
    pub opcode_start: u32,
    pub opcode_end: u32,
}

pub const SEL_CONNECTED_SENTINEL: u32 = u32::MAX;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Tape {
    pub opcodes: Vec<u32>,

    pub input_base: Vec<u32>,
    pub output_base: Vec<u32>,

    pub inputs: Vec<u32>,
    pub outputs: Vec<u32>,

    pub segments: Vec<ExecSegment>,

    pub constants: Vec<u8>,
    #[serde(default)]
    pub node_segments: Vec<NodeSegment>,
}

#[derive(Debug)]
pub enum SelectionSource {
    Baked(Vec<u32>),
    Register(u32),
}

pub struct ResourceStack {
    pub meshes: Vec<Option<MeshHandle>>,
}

impl ResourceStack {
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

impl Default for ResourceStack {
    fn default() -> Self {
        Self::new()
    }
}

pub struct ExecutionContext<'a> {
    pub meshes: &'a mut MeshPool,
    pub gpu: Option<&'a mut GpuContext>,
    pub selection_pool: Vec<Option<Vec<u32>>>,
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
