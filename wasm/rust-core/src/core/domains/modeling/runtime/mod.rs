use crate::core::nodes::types::OpCode;
use crate::core::runtime::executor::handler::OpRegistry;

pub mod edit;
pub mod input;
pub mod output;
pub mod selection;

pub fn register_modeling_ops(op_registry: &mut OpRegistry) {
    op_registry.register(OpCode::MeshInput, input::ops::mesh_input_handler);
    op_registry.register(
        OpCode::SelectElements,
        selection::ops::selection_group_handler,
    );
    op_registry.register(OpCode::MeshOutput, output::ops::mesh_output_handler);
    op_registry.register(OpCode::Extrude, edit::ops::extrude_handler);
}
