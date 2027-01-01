use crate::core::nodes::types::OpCode;
use crate::core::resources::mesh::Mesh;
use crate::core::runtime::types::{
    ExecutionContext, ExecutionResources, ExecutionRuntimeState, Tape,
};
use artemis_plugin_api::{
    CollectionHandle, MeshHandle, NodeHandle, ObjectHandle, PortRuntimeValue,
};

pub struct OpFrame<'a> {
    resources: &'a mut ExecutionResources,
    runtime: &'a mut ExecutionRuntimeState,
    ctx: &'a mut ExecutionContext,
}

#[derive(Clone, Copy, Debug)]
pub struct BoundOutput {
    pub mesh_handle: MeshHandle,
    pub object_handle: ObjectHandle,
}

impl<'a> OpFrame<'a> {
    pub(crate) fn new(
        resources: &'a mut ExecutionResources,
        runtime: &'a mut ExecutionRuntimeState,
        ctx: &'a mut ExecutionContext,
    ) -> Self {
        Self {
            resources,
            runtime,
            ctx,
        }
    }

    pub fn resources_and_runtime_mut(
        &mut self,
    ) -> (&mut ExecutionResources, &mut ExecutionRuntimeState) {
        (&mut *self.resources, &mut *self.runtime)
    }

    pub fn resources(&self) -> &ExecutionResources {
        &*self.resources
    }

    pub fn resources_mut(&mut self) -> &mut ExecutionResources {
        self.resources
    }

    pub fn runtime(&self) -> &ExecutionRuntimeState {
        self.runtime
    }

    pub fn runtime_mut(&mut self) -> &mut ExecutionRuntimeState {
        self.runtime
    }

    pub fn ctx_mut(&mut self) -> &mut ExecutionContext {
        self.ctx
    }

    pub fn read_value(&self, reg: usize) -> Option<PortRuntimeValue> {
        self.resources.values().get(reg).cloned()
    }

    pub fn write_value(&mut self, reg: usize, value: PortRuntimeValue) {
        self.resources.values_mut().set(reg, value);
    }

    pub fn publish_mesh_output(
        &mut self,
        node_id: u32,
        mesh_handle: MeshHandle,
        object_handle: ObjectHandle,
    ) {
        let node_id = NodeHandle(node_id);
        let scene = self.runtime.scene_entities_mut();

        scene.bind_node_mesh(node_id, mesh_handle);

        scene
            .bind_node_object(node_id, object_handle)
            .expect("published object must exist");

        scene.add_mesh(object_handle, mesh_handle);

        if scene.display_mesh(object_handle).is_none() {
            scene.set_display_mesh(object_handle, Some(mesh_handle));
        }
    }

    pub fn ensure_output_mesh_for_node(&mut self, node_id: u32, reg: usize) -> MeshHandle {
        let node_id = NodeHandle(node_id);

        let existing = self.runtime.scene_entities().mesh_for_node(node_id);

        let mesh_handle = match existing {
            Some(handle) => handle,

            None => {
                let handle = self.resources.mesh_pool_mut().insert(Mesh::new());

                self.runtime
                    .scene_entities_mut()
                    .bind_node_mesh(node_id, handle);

                handle
            }
        };

        self.write_value(reg, PortRuntimeValue::Mesh(mesh_handle));

        mesh_handle
    }

    pub fn bind_output_mesh(&mut self, node_id: u32, out_reg: usize) -> BoundOutput {
        let node_handle = NodeHandle(node_id);

        let mesh_handle = match self.runtime.scene_entities().mesh_for_node(node_handle) {
            Some(handle) => handle,

            None => self.resources.mesh_pool_mut().insert(Mesh::new()),
        };

        let object_handle = match self.runtime.scene_entities().object_for_node(node_handle) {
            Some(existing) => existing,

            None => {
                let parent = self
                    .runtime
                    .scene_entities()
                    .scope_collection_for_node(node_handle.0);

                let object = self
                    .runtime
                    .scene_entities_mut()
                    .create_object_in("Geometry", parent);

                self.runtime
                    .scene_entities_mut()
                    .bind_node_object(node_handle, object)
                    .expect("new object must exist");

                object
            }
        };

        self.publish_mesh_output(node_id, mesh_handle, object_handle);

        self.write_value(out_reg, PortRuntimeValue::Object(object_handle));

        BoundOutput {
            mesh_handle,
            object_handle,
        }
    }

    pub fn bind_output_collection(
        &mut self,
        node_id: u32,
        output_register: usize,
        collection_handle: CollectionHandle,
    ) {
        self.runtime
            .scene_entities_mut()
            .bind_node_collection(NodeHandle(node_id), collection_handle)
            .expect("published collection must exist");

        self.write_value(
            output_register,
            PortRuntimeValue::Collection(collection_handle),
        );
    }
}

pub type OpHandler = for<'a> fn(op_idx: usize, tape: &Tape, frame: &mut OpFrame<'a>);

pub struct OpRegistry {
    handlers: Vec<Option<OpHandler>>,
}

impl OpRegistry {
    pub fn new(max_opcode_exclusive: usize) -> Self {
        Self {
            handlers: vec![None; max_opcode_exclusive],
        }
    }

    pub fn register(&mut self, code: OpCode, handler: OpHandler) {
        let idx = code as usize;
        if idx >= self.handlers.len() {
            self.handlers.resize(idx + 1, None);
        }
        if self.handlers[idx].is_some() {
            panic!("opcode handler already registered for {:?}", code);
        }
        self.handlers[idx] = Some(handler);
    }

    #[inline(always)]
    pub fn get(&self, code: OpCode) -> Option<OpHandler> {
        self.handlers.get(code as usize).and_then(|o| *o)
    }
}
