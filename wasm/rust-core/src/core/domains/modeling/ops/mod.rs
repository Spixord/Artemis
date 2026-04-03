use crate::core::runtime::executor::handler::OpRegistry;

pub mod ops;

pub fn register_modeling_ops(op_registry: &mut OpRegistry) {
    op_registry.register(
        crate::core::nodes::types::OpCode::SelectElements,
        ops::select_elements_handler,
    );

    op_registry.register(
        crate::core::nodes::types::OpCode::CopyMeshHandle,
        ops::copy_mesh_handle_handler,
    );
}
