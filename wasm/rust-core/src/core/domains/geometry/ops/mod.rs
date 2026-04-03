use crate::core::domains::geometry::ops::ops::generate_cube_handler;
use crate::core::runtime::executor::handler::OpRegistry;

pub mod ops;

pub fn register_geometry_ops(op_registry: &mut OpRegistry) {
    op_registry.register(
        crate::core::nodes::types::OpCode::GenerateCube,
        generate_cube_handler,
    );
}
