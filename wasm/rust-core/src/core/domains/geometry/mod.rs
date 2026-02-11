use crate::core::domains::ids::CATEGORY_PRIMITIVE;
use crate::core::nodes::executor::handler::OpRegistry;
use crate::core::nodes::registry::NodeRegistry;

mod ops;
mod shaders;

pub fn register_geometry_ops(reg: &mut OpRegistry) {
    ops::register_geometry_ops(reg);
}

pub fn register_geometry_shaders() {
    shaders::register_geometry_shaders();
}

pub fn register_geometry_nodes(reg: &mut NodeRegistry) {
    // Cube node
    {
        use crate::core::nodes::types::{
            DataType, NodeDef, NodeId, NodeMetadata, NodeSignature, OpCode, OpTemplate, Port,
        };

        let signature = NodeSignature {
            inputs: vec![Port {
                name: "Size",
                data_type: DataType::Float,
            }],
            outputs: vec![Port {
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

        reg.register_node(cube_def);
    }

    // register more geometry nodes here similarly
}
