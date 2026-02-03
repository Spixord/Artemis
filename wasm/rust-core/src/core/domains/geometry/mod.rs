use crate::core::domains::geometry::ops::generate_cube_handler;
use crate::core::nodes::executor::handler::OpRegistry;
use crate::core::nodes::types::OpCode;

mod ops;
mod shaders;

pub fn register_geometry_ops(registry: &mut OpRegistry) {
    registry.register(OpCode::GenerateCube, generate_cube_handler);
}
