use crate::core::mesh::Mesh;
use crate::core::nodes::types::OpCode;
use crate::core::runtime::types::{
    ExecutionContext, ExecutionResources, ExecutionRuntimeState, Tape, ValueStore,
};
use artemis_plugin_api::{MeshHandle, PortRuntimeValue};
use std::cell::{Ref, RefCell, RefMut};
use std::rc::Rc;

pub struct OpFrame<'a, 'ctx> {
    resources: &'a mut ExecutionResources,
    runtime: Rc<RefCell<ExecutionRuntimeState>>,
    ctx: &'a mut ExecutionContext<'ctx>,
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

    pub fn values_mut(&mut self) -> &mut ValueStore {
        self.resources.values_mut()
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

    pub fn ctx(&self) -> &ExecutionContext<'ctx> {
        &*self.ctx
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

    pub fn ensure_output_mesh_for_node(&mut self, node_id: u32, reg: usize) -> MeshHandle {
        let existing = self.runtime.borrow().mesh_for_node(node_id);
        let handle = match existing {
            Some(h) => h,
            None => {
                let h = self.resources.mesh_pool_mut().insert(Mesh::new());
                self.runtime.borrow_mut().set_mesh_for_node(node_id, h);
                h
            }
        };
        self.resources
            .values_mut()
            .set(reg, PortRuntimeValue::Mesh(handle));
        handle
    }

    pub fn bind_output_mesh(&mut self, op_idx: usize, tape: &Tape) -> MeshHandle {
        let out_reg = tape.outputs[tape.output_base[op_idx] as usize] as usize;
        let node_id = tape.op_node_owner[op_idx];

        let mesh_handle = self.ensure_output_mesh_for_node(node_id, out_reg);

        let object_handle = self
            .runtime
            .borrow_mut()
            .ensure_object_handle_for_node(node_id);

        if let Some(gpu) = self.ctx.gpu.as_mut() {
            gpu.set_mesh_to_object(mesh_handle, object_handle);
        }

        mesh_handle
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
