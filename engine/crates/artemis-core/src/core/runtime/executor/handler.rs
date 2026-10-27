use crate::core::nodes::types::OpCode;
use crate::core::resources::mesh::Mesh;
use crate::core::runtime::types::{
    ExecutionContext, ExecutionResources, ExecutionRuntimeState, Tape,
};
use artemis_plugin_api::{
    CollectionHandle, MeshHandle, NodeHandle, ObjectHandle, PortRuntimeValue,
};
use std::cell::{Ref, RefCell, RefMut};
use std::rc::Rc;

pub struct OpFrame<'a, 'ctx> {
    resources: &'a mut ExecutionResources,
    runtime: Rc<RefCell<ExecutionRuntimeState>>,
    ctx: &'a mut ExecutionContext<'ctx>,
}

#[derive(Clone, Copy, Debug)]
pub struct BoundOutput {
    pub mesh_handle: MeshHandle,
    pub object_handle: ObjectHandle,
}

impl<'a, 'ctx> OpFrame<'a, 'ctx> {
    pub(crate) fn new(
        resources: &'a mut ExecutionResources,
        runtime: Rc<RefCell<ExecutionRuntimeState>>,
        ctx: &'a mut ExecutionContext<'ctx>,
    ) -> Self {
        Self {
            resources,
            runtime,
            ctx,
        }
    }
}

impl<'a, 'ctx> OpFrame<'a, 'ctx> {
    pub fn resources(&self) -> &ExecutionResources {
        &*self.resources
    }

    pub fn resources_mut(&mut self) -> &mut ExecutionResources {
        self.resources
    }

    pub fn runtime(&self) -> Ref<'_, ExecutionRuntimeState> {
        self.runtime.borrow()
    }

    pub fn runtime_mut(&self) -> RefMut<'_, ExecutionRuntimeState> {
        self.runtime.borrow_mut()
    }

    pub fn runtime_handle(&self) -> Rc<RefCell<ExecutionRuntimeState>> {
        self.runtime.clone()
    }

    pub fn ctx_mut(&mut self) -> &mut ExecutionContext<'ctx> {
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

        let mut runtime = self.runtime.borrow_mut();

        let scene = runtime.scene_entities_mut();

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

        let existing = self
            .runtime
            .borrow()
            .scene_entities()
            .mesh_for_node(node_id);

        let mesh_handle = match existing {
            Some(handle) => handle,

            None => {
                let handle = self.resources.mesh_pool_mut().insert(Mesh::new());

                self.runtime
                    .borrow_mut()
                    .scene_entities_mut()
                    .bind_node_mesh(node_id, handle);

                handle
            }
        };

        self.write_value(reg, PortRuntimeValue::Mesh(mesh_handle));

        mesh_handle
    }

    pub fn bind_output_mesh(&mut self, node_id: u32, out_reg: usize) -> BoundOutput {
        let node_id = NodeHandle(node_id);

        let mesh_handle = match self
            .runtime
            .borrow()
            .scene_entities()
            .mesh_for_node(node_id)
        {
            Some(handle) => handle,

            None => self.resources.mesh_pool_mut().insert(Mesh::new()),
        };

        let object_handle = {
            let mut runtime = self.runtime.borrow_mut();

            if let Some(existing) = runtime.scene_entities().object_for_node(node_id) {
                existing
            } else {
                let parent = runtime
                    .scene_entities()
                    .scope_collection_for_node(node_id.0);
                let object = runtime
                    .scene_entities_mut()
                    .create_object_in("Geometry", parent);

                runtime
                    .scene_entities_mut()
                    .bind_node_object(node_id, object)
                    .expect("new object must exist");

                object
            }
        };

        self.publish_mesh_output(node_id.0, mesh_handle, object_handle);

        self.write_value(out_reg, PortRuntimeValue::Object(object_handle));

        BoundOutput {
            mesh_handle,
            object_handle,
        }
    }

    pub fn bind_output_collection(
        &mut self,
        node_id: u32,
        out_reg: usize,
        collection_handle: CollectionHandle,
    ) {
        self.runtime
            .borrow_mut()
            .scene_entities_mut()
            .bind_node_collection(NodeHandle(node_id), collection_handle)
            .expect("published collection must exist");

        self.write_value(out_reg, PortRuntimeValue::Collection(collection_handle));
    }
}

pub type OpHandler =
    for<'a, 'ctx> fn(viewport_id: u32, op_idx: usize, tape: &Tape, frame: &mut OpFrame<'a, 'ctx>);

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
