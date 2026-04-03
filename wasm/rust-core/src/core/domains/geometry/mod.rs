use crate::core::domains::geometry::shaders::cube::CUBE_WGSL;
use crate::core::domains::ids::{CATEGORY_PRIMITIVE, DOMAIN_GEOMETRY};
use crate::core::nodes::gpu::shader::{ShaderDefinition, ShaderLayoutType};
use crate::core::nodes::types::{
    CategoryDef, DataType, DefaultValue, DomainDef, InputPort, NodeDef, NodeId, NodeMetadata,
    NodeSignature, OpCode, OpTemplate, OutputPort,
};
use crate::core::registry::CoreRegistryBuilder;
use crate::core::runtime::executor::handler::OpRegistry;

mod ops;
mod shaders;

pub fn register_geometry_ops(reg: &mut OpRegistry) {
    ops::register_geometry_ops(reg);
}

pub fn register_geometry_domain(builder: &mut CoreRegistryBuilder) {
    builder.register_domain(DomainDef {
        id: DOMAIN_GEOMETRY,
        name: "Geometry",
        description: "Geometry generation",
    });
}

pub fn register_geometry_categories(builder: &mut CoreRegistryBuilder) {
    builder.register_category(CategoryDef {
        id: CATEGORY_PRIMITIVE,
        domain: DOMAIN_GEOMETRY,
        parents: vec![],
        name: "Primitive",
        description: "Basic shapes",
    });
}

pub fn register_geometry_nodes(builder: &mut CoreRegistryBuilder) {
    // Cube node
    {
        let signature = NodeSignature {
            inputs: vec![InputPort {
                name: "Size",
                data_type: DataType::Float,
                default: Some(DefaultValue::Float(2.0)),
                widget: None,
                options: None,
            }],
            outputs: vec![OutputPort {
                name: "Mesh",
                data_type: DataType::Mesh,
            }],
        };

        static CUBE_LOWERING: [OpTemplate; 1] = [OpTemplate {
            op: OpCode::GenerateCube,
            inputs: &[0],
            outputs: &[0],
        }];

        let cube_def = NodeDef {
            id: NodeId(0),
            metadata: NodeMetadata {
                label: "Cube",
                description: "Generate a cube primitive with configurable size",
                category: CATEGORY_PRIMITIVE,
            },
            signature,
            lowering: &CUBE_LOWERING,
        };

        builder.register_node(cube_def);

        builder.register_shader(ShaderDefinition {
            opcode: OpCode::GenerateCube,
            source: CUBE_WGSL,
            layout: ShaderLayoutType::Geometry,
            entry_point: Some("main"),
        });
    }
}
