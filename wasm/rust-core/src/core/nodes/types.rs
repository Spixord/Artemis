use crate::core::mesh::Mesh;
use crate::core::nodes::gpu::backend::GpuContext;
use crate::core::overlay::state::OverlayMode;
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

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub enum DefaultValue {
    Bool(bool),
    Int(i32),
    Float(f32),
    Vec3([f32; 3]),
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct InputPort {
    pub name: &'static str,
    pub data_type: DataType,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub default: Option<DefaultValue>,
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

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Tape {
    pub opcodes: Vec<u32>,

    pub input_base: Vec<u32>,
    pub output_base: Vec<u32>,

    pub inputs: Vec<u32>,
    pub outputs: Vec<u32>,

    pub segments: Vec<ExecSegment>,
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

    pub fn resolve_mesh(&self, reg_index: usize, _pool: &MeshPool) -> Option<MeshHandle> {
        self.meshes.get(reg_index)?.as_ref().copied()
    }
}

impl Default for ResourceStack {
    fn default() -> Self {
        Self::new()
    }
}

pub enum ExecMode {
    Preview,
    Final,
}

#[derive(Debug, Clone)]
pub struct PendingSelection {
    pub mesh_handle: u32,
    pub mode: OverlayMode,
    pub indices: Vec<u32>,
}

pub struct ExecutionContext<'a> {
    pub mode: ExecMode,
    pub meshes: &'a mut MeshPool,
    pub gpu: Option<&'a mut GpuContext>,
    pub pending_selection: Option<PendingSelection>,
}
