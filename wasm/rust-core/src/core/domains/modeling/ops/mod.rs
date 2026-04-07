use crate::core::nodes::types::OpCode;
use crate::core::runtime::executor::handler::OpRegistry;

pub mod ops;

pub fn register_modeling_ops(op_registry: &mut OpRegistry) {
    op_registry.register(OpCode::MeshInput, ops::mesh_input_handler);

    op_registry.register(OpCode::SelectElements, ops::selection_group_handler);

    op_registry.register(OpCode::MeshOutput, ops::mesh_output_handler);
}
