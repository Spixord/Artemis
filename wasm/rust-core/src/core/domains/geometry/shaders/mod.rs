mod cube;

use crate::core::domains::geometry::shaders::cube::GENERATE_CUBE_WGSL;
use crate::core::nodes::gpu::registry::{register_shader, ShaderLayoutType};
use crate::core::nodes::types::OpCode;

pub fn register_geometry_shaders() {
    register_shader(
        OpCode::GenerateCube,
        GENERATE_CUBE_WGSL,
        ShaderLayoutType::Geometry,
    );

    // Future shaders can be registered here
}
