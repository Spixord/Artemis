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

impl DomainId {
    pub const fn raw(self) -> u32 {
        self.0
    }
}
impl CategoryId {
    pub const fn raw(self) -> u32 {
        self.0
    }
}
impl NodeId {
    pub const fn raw(self) -> u32 {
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
    pub inputs: Vec<Port>,
    pub outputs: Vec<Port>,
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

impl Registers {
    pub fn new() -> Self {
        Self {
            f32s: Vec::new(),
            vec3s: Vec::new(),
            mat4s: Vec::new(),
        }
    }

    pub fn with_capacity(f32_count: usize, vec3_count: usize, mat4_count: usize) -> Self {
        Self {
            f32s: Vec::with_capacity(f32_count),
            vec3s: Vec::with_capacity(vec3_count),
            mat4s: Vec::with_capacity(mat4_count),
        }
    }
}

impl Default for Registers {
    fn default() -> Self {
        Self::new()
    }
}

pub struct ResourceStack {
    pub meshes: Vec<MeshHandle>,
}

impl ResourceStack {
    pub fn new() -> Self {
        Self { meshes: Vec::new() }
    }

    pub fn get_or_create_mesh(&mut self, reg_index: usize, pool: &mut MeshPool) -> MeshHandle {
        // Ensure stack is large enough
        if self.meshes.len() <= reg_index {
            self.meshes.resize(reg_index + 1, MeshHandle(0));
        }

        if self.meshes[reg_index].0 != 0 {
            // Return existing handle
            self.meshes[reg_index]
        } else {
            // Create new mesh, store handle, and return it
            let handle = pool.insert(Mesh::new());
            self.meshes[reg_index] = handle;
            handle
        }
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

pub struct ExecutionContext<'a> {
    pub mode: ExecMode,
    pub meshes: &'a mut MeshPool,
    pub gpu: Option<&'a mut GpuContext>,
}
