use crate::core::nodes::types::OpCode;
use crate::core::resources::pools::MeshHandle;
use crate::core::runtime::types::{ExecutionContext, ExecutionMapping, ExecutionResources, ExecutionRuntimeState, Tape, ValueStore};

pub struct OpFrame<'a, 'ctx> {
    resources: &'a mut ExecutionResources,
    mapping: &'a mut ExecutionMapping,
    runtime: &'a mut ExecutionRuntimeState,
    ctx: &'a mut ExecutionContext<'ctx>,
}

impl<'a, 'ctx> OpFrame<'a, 'ctx> {
    pub(crate) fn new(
        resources: &'a mut ExecutionResources,
        mapping: &'a mut ExecutionMapping,
        runtime: &'a mut ExecutionRuntimeState,
        ctx: &'a mut ExecutionContext<'ctx>,
    ) -> Self {
        Self {
            resources,
            mapping,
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

    pub fn values(&self) -> &ValueStore {
        self.resources.values()
    }

    pub fn values_mut(&mut self) -> &mut ValueStore {
        self.resources.values_mut()
    }

    pub fn mapping(&self) -> &ExecutionMapping {
        &*self.mapping
    }

    pub fn mapping_mut(&mut self) -> &mut ExecutionMapping {
        self.mapping
    }

    pub fn runtime(&self) -> &ExecutionRuntimeState {
        &*self.runtime
    }

    pub fn runtime_mut(&mut self) -> &mut ExecutionRuntimeState {
        self.runtime
    }
    
    pub fn ctx(&self) -> &ExecutionContext<'ctx> {
        &*self.ctx
    }

    pub fn ctx_mut(&mut self) -> &mut ExecutionContext<'ctx> {
        self.ctx
    }

    pub fn ensure_output_mesh(&mut self, reg: usize) -> MeshHandle {
        self.resources.ensure_mesh_for_register(reg)
    }
}

pub type OpHandler =
    for<'a, 'ctx> fn(op_idx: usize, tape: &Tape, frame: &mut OpFrame<'a, 'ctx>);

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
