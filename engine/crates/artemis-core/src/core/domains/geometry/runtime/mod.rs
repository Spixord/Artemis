use crate::core::domains::geometry::runtime::image::ops::reference_image_handler;
use crate::core::domains::geometry::runtime::primitive::ops::{
    generate_cone_handler, generate_cube_handler, generate_cylinder_handler,
    generate_plane_handler, generate_sphere_handler, generate_torus_handler,
};
use crate::core::domains::geometry::runtime::transform::ops::transform_handler;
use crate::core::nodes::types::OpCode;
use crate::core::runtime::executor::handler::OpRegistry;

pub mod image;
pub mod primitive;
pub mod transform;

pub fn register_geometry_ops(op_registry: &mut OpRegistry) {
    op_registry.register(OpCode::GenerateCube, generate_cube_handler);
    op_registry.register(OpCode::GeneratePlane, generate_plane_handler);
    op_registry.register(OpCode::GenerateSphere, generate_sphere_handler);
    op_registry.register(OpCode::GenerateCylinder, generate_cylinder_handler);
    op_registry.register(OpCode::GenerateCone, generate_cone_handler);
    op_registry.register(OpCode::GenerateTorus, generate_torus_handler);
    op_registry.register(OpCode::Transform, transform_handler);
    op_registry.register(OpCode::ReferenceImage, reference_image_handler);
}
