use crate::core::domains::ids::{CATEGORY_SELECTION, DOMAIN_MODELING};
use crate::core::nodes::types::{
    CategoryDef, DataType, DefaultValue, DomainDef, InputPort, InputWidget, NodeDef, NodeId,
    NodeMetadata, NodeSignature, OpCode, OpTemplate, OutputPort, SelectOption,
};
use crate::core::registry::CoreRegistryBuilder;
use crate::core::runtime::executor::handler::OpRegistry;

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
        const OVERLAY_TYPE_OPTIONS: [SelectOption; 3] = [
            SelectOption {
                value: 0,
                label: "Vertex",
            },
            SelectOption {
                value: 1,
                label: "Edge",
            },
            SelectOption {
                value: 2,
                label: "Face",
            },
        ];

        let signature = NodeSignature {
            inputs: vec![
                InputPort {
                    name: "Mesh",
                    data_type: DataType::Mesh,
                    default: None,
                    widget: None,
                    options: None,
                },
                InputPort {
                    name: "Indices",
                    data_type: DataType::Selection,
                    default: None,
                    widget: None,
                    options: None,
                },
                InputPort {
                    name: "Overlay Type",
                    data_type: DataType::Int,
                    default: Some(DefaultValue::Int(2)),
                    widget: Some(InputWidget::Select),
                    options: Some(OVERLAY_TYPE_OPTIONS.to_vec()),
                },
            ],
            outputs: vec![OutputPort {
                name: "Selection",
                data_type: DataType::Selection,
            }],
        };

        static SELECTION_LOWERING: [OpTemplate; 1] = [OpTemplate {
            op: OpCode::SelectElements,
            inputs: &[0, 1, 2],
            outputs: &[0],
        }];

        let selection_def = NodeDef {
            id: NodeId(1),
            metadata: NodeMetadata {
                label: "Selection Group",
                description: "Stores a selection group of mesh components",
                category: CATEGORY_SELECTION,
            },
            signature,
            lowering: &SELECTION_LOWERING,
        };

        builder.register_node(selection_def);
    }
}
