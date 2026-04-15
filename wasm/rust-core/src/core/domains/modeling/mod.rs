use crate::core::domains::ids::{
    CATEGORY_MODELING_EDIT, CATEGORY_MODELING_INPUT, CATEGORY_MODELING_OUTPUT,
    CATEGORY_MODELING_SELECTION, DOMAIN_MODELING, NODE_MODELING_EDIT_EXTRUDE,
    NODE_MODELING_INPUT_MESH_INPUT, NODE_MODELING_OUTPUT_MESH_OUTPUT,
    NODE_MODELING_SELECTION_SELECTION_GROUP,
};
use crate::core::nodes::types::{
    CategoryDef, DataType, DefaultValue, DomainDef, InputPort, InputWidget, NodeDef, NodeMetadata,
    NodeSignature, OpCode, OpTemplate, OutputPort, SelectOption,
};
use crate::core::registry::CoreRegistryBuilder;
use crate::core::runtime::executor::handler::OpRegistry;

pub mod extrude;
pub mod runtime;

pub fn register_modeling_ops(reg: &mut OpRegistry) {
    runtime::register_modeling_ops(reg);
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
        id: CATEGORY_MODELING_INPUT,
        domain: DOMAIN_MODELING,
        parents: vec![],
        name: "Input",
        description: "Graph input nodes",
    });

    builder.register_category(CategoryDef {
        id: CATEGORY_MODELING_OUTPUT,
        domain: DOMAIN_MODELING,
        parents: vec![],
        name: "Output",
        description: "Graph output nodes",
    });

    builder.register_category(CategoryDef {
        id: CATEGORY_MODELING_SELECTION,
        domain: DOMAIN_MODELING,
        parents: vec![],
        name: "Selection",
        description: "Element selection nodes",
    });

    builder.register_category(CategoryDef {
        id: CATEGORY_MODELING_EDIT,
        domain: DOMAIN_MODELING,
        parents: vec![],
        name: "Edit",
        description: "Mesh editing operations",
    });
}

pub fn register_modeling_nodes(builder: &mut CoreRegistryBuilder) {
    {
        const QUERY_OPTIONS: [SelectOption; 4] = [
            SelectOption {
                value: 0,
                label: "Viewport",
            },
            SelectOption {
                value: 1,
                label: "Bounding Box",
            },
            SelectOption {
                value: 2,
                label: "All",
            },
            SelectOption {
                value: 3,
                label: "None",
            },
        ];
        const ELEM_OPTIONS: [SelectOption; 3] = [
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

        static SG_LOWERING: [OpTemplate; 1] = [OpTemplate {
            op: OpCode::SelectElements,
            inputs: &[0, 1, 2],
            outputs: &[0],
        }];
        builder.register_node(NodeDef {
            id: NODE_MODELING_SELECTION_SELECTION_GROUP,
            metadata: NodeMetadata {
                label: "Selection Group",
                description: "Filters mesh elements via viewport pick or other queries",
                category: CATEGORY_MODELING_SELECTION,
            },
            signature: NodeSignature {
                inputs: vec![
                    InputPort {
                        name: "Mesh",
                        data_type: DataType::Mesh,
                        default: None,
                        widget: None,
                        options: None,
                    },
                    InputPort {
                        name: "Query Mode",
                        data_type: DataType::Int,
                        default: Some(DefaultValue::Int(0)),
                        widget: Some(InputWidget::Select),
                        options: Some(QUERY_OPTIONS.to_vec()),
                    },
                    InputPort {
                        name: "Element Type",
                        data_type: DataType::Int,
                        default: Some(DefaultValue::Int(2)),
                        widget: Some(InputWidget::Select),
                        options: Some(ELEM_OPTIONS.to_vec()),
                    },
                ],
                outputs: vec![OutputPort {
                    name: "Selection",
                    data_type: DataType::Selection,
                }],
            },
            lowering: &SG_LOWERING,
        });

        static MI_LOWERING: [OpTemplate; 1] = [OpTemplate {
            op: OpCode::MeshInput,
            inputs: &[],
            outputs: &[0],
        }];
        builder.register_node(NodeDef {
            id: NODE_MODELING_INPUT_MESH_INPUT,
            metadata: NodeMetadata {
                label: "Mesh Input",
                description: "Source mesh from the geometry graph",
                category: CATEGORY_MODELING_INPUT,
            },
            signature: NodeSignature {
                inputs: vec![],
                outputs: vec![OutputPort {
                    name: "Mesh",
                    data_type: DataType::Mesh,
                }],
            },
            lowering: &MI_LOWERING,
        });

        static MO_LOWERING: [OpTemplate; 1] = [OpTemplate {
            op: OpCode::MeshOutput,
            inputs: &[0, 1],
            outputs: &[],
        }];
        builder.register_node(NodeDef {
            id: NODE_MODELING_OUTPUT_MESH_OUTPUT,
            metadata: NodeMetadata {
                label: "Mesh Output",
                description: "Active display output for this modeling graph",
                category: CATEGORY_MODELING_OUTPUT,
            },
            signature: NodeSignature {
                inputs: vec![
                    InputPort {
                        name: "Mesh",
                        data_type: DataType::Mesh,
                        default: None,
                        widget: None,
                        options: None,
                    },
                    InputPort {
                        name: "Active",
                        data_type: DataType::Bool,
                        default: Some(DefaultValue::Bool(true)),
                        widget: None,
                        options: None,
                    },
                ],
                outputs: vec![],
            },
            lowering: &MO_LOWERING,
        });

        const EXTRUDE_DIR_OPTIONS: [SelectOption; 6] = [
            SelectOption {
                value: 0,
                label: "Face Normal",
            },
            SelectOption {
                value: 1,
                label: "Vertex Normal",
            },
            SelectOption {
                value: 2,
                label: "Global X",
            },
            SelectOption {
                value: 3,
                label: "Global Y",
            },
            SelectOption {
                value: 4,
                label: "Global Z",
            },
            SelectOption {
                value: 5,
                label: "Custom Axis",
            },
        ];

        static EXTRUDE_LOWERING: [OpTemplate; 1] = [OpTemplate {
            op: OpCode::Extrude,
            // port indices into NodeSignature.inputs
            inputs: &[0, 1, 2, 3, 4, 5, 6],
            outputs: &[0],
        }];

        builder.register_node(NodeDef {
            id: NODE_MODELING_EDIT_EXTRUDE,
            metadata: NodeMetadata {
                label: "Extrude",
                description: "Extrude selected faces along a direction",
                category: CATEGORY_MODELING_EDIT,
            },
            signature: NodeSignature {
                inputs: vec![
                    InputPort {
                        name: "Mesh",
                        data_type: DataType::Mesh,
                        default: None,
                        widget: None,
                        options: None,
                    },
                    InputPort {
                        name: "Selection",
                        data_type: DataType::Selection,
                        default: None,
                        widget: None,
                        options: None,
                    },
                    InputPort {
                        name: "Distance",
                        data_type: DataType::Float,
                        default: Some(DefaultValue::Float(1.0)),
                        widget: Some(InputWidget::Text),
                        options: None,
                    },
                    InputPort {
                        name: "Direction",
                        data_type: DataType::Int,
                        default: Some(DefaultValue::Int(0)),
                        widget: Some(InputWidget::Select),
                        options: Some(EXTRUDE_DIR_OPTIONS.to_vec()),
                    },
                    InputPort {
                        name: "Axis",
                        data_type: DataType::Vec3,
                        default: Some(DefaultValue::Vec3([0., 1., 0.])),
                        widget: None,
                        options: None,
                    },
                    InputPort {
                        name: "Create Caps",
                        data_type: DataType::Bool,
                        default: Some(DefaultValue::Bool(true)),
                        widget: None,
                        options: None,
                    },
                    InputPort {
                        name: "Individual Faces",
                        data_type: DataType::Bool,
                        default: Some(DefaultValue::Bool(false)),
                        widget: None,
                        options: None,
                    },
                ],
                outputs: vec![OutputPort {
                    name: "Mesh",
                    data_type: DataType::Mesh,
                }],
            },
            lowering: &EXTRUDE_LOWERING,
        });
    }
}
