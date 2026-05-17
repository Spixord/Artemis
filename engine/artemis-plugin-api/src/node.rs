use crate::error::PluginResult;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub enum PortType {
    Mesh,
    Float,
    Vec3,
    Bool,
    String,
    Integer,
    Handle(u32),
}

#[derive(Debug, Clone)]
pub struct PortDecl {
    pub name: &'static str,
    pub ty: PortType,
    pub optional: bool,
    pub default_value: Option<PortDefault>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub enum PortDefault {
    Float(f64),
    Bool(bool),
    String(&'static str),
    Integer(i64),
}

pub struct NodeDeclaration {
    pub name: &'static str,
    pub display_name: &'static str,
    pub category: &'static str,
    pub inputs: &'static [PortDecl],
    pub outputs: &'static [PortDecl],
    /// The actual computation. Context gives access to allocated resources.
    pub eval_fn: NodeEvalFn,
}

pub type NodeEvalFn =
    fn(inputs: &[PortValue], ctx: &mut NodeEvalContext) -> PluginResult<Vec<PortValue>>;

/// Runtime value flowing through a port
#[derive(Debug, Clone)]
pub enum PortValue {
    Mesh(MeshHandle),
    Float(f64),
    Vec3([f64; 3]),
    Bool(bool),
    String(String),
    Integer(i64),
    Handle(OpaqueHandle),
    List(Vec<PortValue>),
    Null,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct MeshHandle(pub u64);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct OpaqueHandle {
    pub plugin_id: u32,
    pub local_id: u64,
}

pub struct NodeEvalContext<'a> {
    pub mesh_allocator: &'a mut dyn MeshAllocator,
    pub node_state: &'a mut dyn NodeState,
    pub plugin_id: u32,
    pub handle_counter: &'a mut u64,
}

impl<'a> NodeEvalContext<'a> {
    pub fn next_opaque_handle(&mut self) -> OpaqueHandle {
        let local_id = *self.handle_counter;
        *self.handle_counter += 1;
        OpaqueHandle {
            plugin_id: self.plugin_id,
            local_id,
        }
    }
}

pub trait MeshAllocator {
    fn alloc_mesh(&mut self, vertices: Vec<[f32; 3]>, indices: Vec<u32>) -> MeshHandle;
    fn free_mesh(&mut self, handle: MeshHandle);
}

pub trait NodeState {
    fn get(&self, key: &str) -> Option<Vec<u8>>;
    fn set(&mut self, key: &str, value: Vec<u8>);
}
