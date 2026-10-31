use crate::error::PluginResult;
use artemis_shared::handles::{CollectionHandle, EntityHandle, MeshHandle, ObjectHandle};
use artemis_shared::node::{ExecutionPolicy, ViewSemantics};
use artemis_shared::port::{PortDataType, PortDefaultValue, PortRuntimeValue};

#[derive(Debug, Clone)]
pub struct PortDeclaration {
    pub name: &'static str,
    pub data_type: PortDataType,
    pub optional: bool,
    pub default_value: Option<PortDefaultValue>,
}

#[derive(Debug)]
pub struct NodeDeclaration {
    pub domain: &'static str,
    pub category: &'static str,
    pub name: &'static str,
    pub display_name: &'static str,
    pub inputs: &'static [PortDeclaration],
    pub outputs: &'static [PortDeclaration],
    pub view: ViewSemantics,
    pub exec_policy: ExecutionPolicy,
    /// The actual computation. Context gives access to allocated resources.
    pub eval_fn: NodeEvalFn,
}

pub type NodeEvalFn = fn(
    inputs: &[PortRuntimeValue],
    ctx: &mut NodeEvalContext,
) -> PluginResult<Vec<PortRuntimeValue>>;

pub struct NodeEvalContext<'a> {
    pub mesh_allocator: &'a mut dyn MeshAllocator,
    pub scene_allocator: &'a mut dyn SceneAllocator,
    pub node_state: &'a mut dyn NodeState,
    pub plugin_id: u32,
    pub handle_counter: &'a mut u64,
}

pub trait MeshAllocator {
    fn alloc_mesh(&mut self, vertices: Vec<[f32; 3]>, indices: Vec<u32>) -> MeshHandle;
    fn free_mesh(&mut self, handle: MeshHandle);
}

pub trait SceneAllocator {
    fn alloc_collection(
        &mut self,
        name: &str,
        parent: Option<CollectionHandle>,
    ) -> CollectionHandle;

    fn alloc_object(&mut self, name: &str, parent: Option<CollectionHandle>) -> ObjectHandle;

    /// Object bound to the executing node by an earlier evaluation, if any.
    /// Lets a node update its output in place instead of creating a duplicate.
    fn current_object(&self) -> Option<ObjectHandle> {
        None
    }

    fn set_object_mesh(&mut self, object: ObjectHandle, mesh: MeshHandle);

    fn set_object_transform(
        &mut self,
        object: ObjectHandle,
        translation: [f32; 3],
        rotation_xyzw: [f32; 4],
        scale: [f32; 3],
    );

    fn set_visible(&mut self, entity: EntityHandle, visible: bool);
}

pub trait NodeState {
    fn get(&self, key: &str) -> Option<Vec<u8>>;
    fn set(&mut self, key: &str, value: Vec<u8>);
    fn revision(&self) -> u64 {
        0
    }
}
