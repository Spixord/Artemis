use crate::core::nodes::gpu::backend::GpuContext;
use crate::core::resources::pools::{MeshHandle, MeshPool};
use serde::{Deserialize, Serialize};
use std::ops::Range;

#[derive(Debug, Serialize, Deserialize, Clone, Copy, Hash, PartialEq, Eq)]
pub struct DomainId(u32);

#[derive(Debug, Serialize, Deserialize, Clone, Copy, Hash, PartialEq, Eq)]
pub struct CategoryId(u32);

#[derive(Debug, Serialize, Deserialize, Clone, Copy, Hash, PartialEq, Eq)]
pub struct NodeId(u32);

impl DomainId {
    pub(crate) fn new(raw: u32) -> Self {
        Self(raw)
    }
    pub(crate) fn raw(self) -> u32 {
        self.0
    }
}

impl CategoryId {
    pub(crate) fn new(raw: u32) -> Self {
        Self(raw)
    }
    pub(crate) fn raw(self) -> u32 {
        self.0
    }
}

impl NodeId {
    pub(crate) fn new(raw: u32) -> Self {
        Self(raw)
    }
    pub(crate) fn raw(self) -> u32 {
        self.0
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DomainDef {
    pub id: DomainId,
    pub name: &'static str,
    pub description: &'static str,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CategoryDef {
    pub id: CategoryId,
    pub domain: DomainId,
    pub parents: smallvec::SmallVec<[CategoryId; 1]>,
    pub name: &'static str,
    pub description: &'static str,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NodeMetadata {
    pub label: &'static str,
    pub description: &'static str,
    pub category: CategoryId,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NodeSignature {
    inputs: Vec<Port>,
    outputs: Vec<Port>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DataType {
    Bool,
    Int,
    Float,
    Vec3,
    Mat4,
    Mesh,
    Texture,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Port {
    pub name: &'static str,
    pub data_type: DataType,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Hash)]
#[repr(u32)]
pub enum OpCode {
    GenerateCube = 0,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OpTemplate {
    pub op: OpCode,
    pub inputs: &'static [u32],
    pub outputs: &'static [u32],
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NodeDef {
    pub id: NodeId,
    pub metadata: NodeMetadata,
    pub signature: NodeSignature,
    pub lowering: &'static [OpTemplate],
}

pub enum ExecSegment {
    Cpu { range: Range<u32> },
    Gpu { range: Range<u32> },
}

pub struct Tape {
    pub opcodes: Vec<u32>,

    pub input_base: Vec<u32>,
    pub output_base: Vec<u32>,

    pub inputs: Vec<u32>,
    pub outputs: Vec<u32>,

    pub segments: Vec<ExecSegment>,
}

pub struct Registers {
    pub f32s: Vec<f32>,
    pub vec3s: Vec<[f32; 3]>,
    pub mat4s: Vec<[[f32; 4]; 4]>,
}

pub struct ResourceStack {
    pub meshes: Vec<MeshHandle>,
}

pub enum ExecMode {
    Preview,
    Final,
}

pub struct ExecutionContext<'a> {
    pub mode: ExecMode,
    pub meshes: &'a mut MeshPool,
    pub gpu: Option<&'a mut GpuContext>,
}
