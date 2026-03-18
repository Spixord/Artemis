use crate::core::domains::ids::{CATEGORY_SELECTION, DOMAIN_MODELING};
use crate::core::nodes::executor::handler::OpRegistry;
use crate::core::nodes::types::{
    CategoryDef, DataType, DomainDef, InputPort, NodeDef, NodeId, NodeMetadata, NodeSignature,
    OpCode, OpTemplate, OutputPort,
};
use crate::core::registry::CoreRegistryBuilder;

pub mod extrude;
pub mod prelude;
pub mod preview;
pub mod registry;
pub mod traits;
pub mod transaction;
// Utilities
mod ops;
pub mod utils;

pub fn register_modeling_ops(reg: &mut OpRegistry) {
    ops::register_modeling_ops(reg);
}

pub fn register_modeling_domain(builder: &mut CoreRegistryBuilder) {
    builder.register_domain(DomainDef {
        id: DOMAIN_MODELING,
        name: "Modeling",
        description: "Mesh editing and selection",
    });
}

pub fn register_modeling_categories(builder: &mut CoreRegistryBuilder) {
    builder.register_category(CategoryDef {
        id: CATEGORY_SELECTION,
        domain: DOMAIN_MODELING,
        parents: vec![],
        name: "Selection",
        description: "Element selection nodes",
    });
}

pub fn register_modeling_nodes(builder: &mut CoreRegistryBuilder) {
    {
        let signature = NodeSignature {
            inputs: vec![InputPort {
                name: "Mesh",
                data_type: DataType::Mesh,
                default: None,
            }],
            outputs: vec![OutputPort {
                name: "Selection",
                data_type: DataType::Selection,
            }],
        };

        static SELECTION_LOWERING: [OpTemplate; 1] = [OpTemplate {
            op: OpCode::SelectElements,
            inputs: &[0],
            outputs: &[0],
        }];

        let selection_def = NodeDef {
            id: NodeId(1),
            metadata: NodeMetadata {
                label: "Manual Selection",
                description: "Stores a manual selection of components",
                category: CATEGORY_SELECTION,
            },
            signature,
            lowering: &SELECTION_LOWERING,
        };

        builder.register_node(selection_def);
    }
}
