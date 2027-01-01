use crate::core::domains::ids::{
    CATEGORY_MODELING_EDIT, CATEGORY_MODELING_INPUT, CATEGORY_MODELING_SELECTION, DOMAIN_MODELING,
    NODE_MODELING_EDIT_BEVEL, NODE_MODELING_EDIT_EXTRUDE, NODE_MODELING_EDIT_INSET,
    NODE_MODELING_SELECTION_SELECTION_GROUP, NODE_MODELING_SOURCE_PROXY,
};
use crate::core::nodes::types::{
    CategoryDef, DomainDef, GeometryRequirements, InputPort, NodeDef, NodeMetadata, NodeSignature,
    OpCode, OpTemplate, OutputPort, PortAttributes,
};
use crate::core::registry::CoreRegistryBuilder;
use crate::core::runtime::executor::handler::OpRegistry;
use artemis_plugin_api::{
    DisplayBinding, ExecutionPolicy, PortDataType, PortDefaultValue, PortInputWidget,
    PortSelectOption, ViewSemantics,
};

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
        static SOURCE_PROXY_LOWERING: [OpTemplate; 1] = [OpTemplate {
            op: OpCode::SourceProxy,
            inputs: &[],
            outputs: &[0],
        }];

        builder.register_node(NodeDef {
            id: NODE_MODELING_SOURCE_PROXY,
            metadata: NodeMetadata {
                label: "Source",
                description: "Hidden source proxy for the opened geometry node",
                category: CATEGORY_MODELING_INPUT,
                visible: Some(false),
            },
            signature: NodeSignature {
                inputs: vec![],
                outputs: vec![OutputPort {
                    name: "Mesh",
                    data_type: PortDataType::Mesh,
                }],
            },
            lowering: &SOURCE_PROXY_LOWERING,
            view: ViewSemantics {
                display: DisplayBinding::Output { port: 0 },
                overlay: DisplayBinding::Output { port: 0 },
                pickable: false,
            },
            exec_policy: ExecutionPolicy::Always,
            geometry_requirements: GeometryRequirements::default(),
        });
    }

    {
        const QUERY_OPTIONS: [PortSelectOption; 4] = [
            PortSelectOption {
                value: 0,
                label: "Viewport",
            },
            PortSelectOption {
                value: 1,
                label: "Bounding Box",
            },
            PortSelectOption {
                value: 2,
                label: "All",
            },
            PortSelectOption {
                value: 3,
                label: "None",
            },
        ];
        const ELEM_OPTIONS: [PortSelectOption; 3] = [
            PortSelectOption {
                value: 0,
                label: "Vertex",
            },
            PortSelectOption {
                value: 1,
                label: "Edge",
            },
            PortSelectOption {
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
                visible: None,
            },
            signature: NodeSignature {
                inputs: vec![
                    InputPort {
                        name: "Mesh",
                        data_type: PortDataType::Mesh,
                        default_value: None,
                        widget: None,
                        options: None,
                        attributes: None,
                    },
                    InputPort {
                        name: "Query Mode",
                        data_type: PortDataType::Int,
                        default_value: Some(PortDefaultValue::Int(0)),
                        widget: Some(PortInputWidget::Select),
                        options: Some(QUERY_OPTIONS.to_vec()),
                        attributes: None,
                    },
                    InputPort {
                        name: "Element Type",
                        data_type: PortDataType::Int,
                        default_value: Some(PortDefaultValue::Int(2)),
                        widget: Some(PortInputWidget::Select),
                        options: Some(ELEM_OPTIONS.to_vec()),
                        attributes: None,
                    },
                ],
                outputs: vec![OutputPort {
                    name: "Selection",
                    data_type: PortDataType::Selection,
                }],
            },
            lowering: &SG_LOWERING,
            view: ViewSemantics {
                display: DisplayBinding::Input { port: 0 },
                overlay: DisplayBinding::Input { port: 0 },
                pickable: true,
            },
            exec_policy: ExecutionPolicy::Always,
            geometry_requirements: GeometryRequirements {
                input_port: Some(0),
                indices: true,
                ..GeometryRequirements::default()
            },
        });
    }

    {
        const EXTRUDE_DIR_OPTIONS: [PortSelectOption; 6] = [
            PortSelectOption {
                value: 0,
                label: "Face Normal",
            },
            PortSelectOption {
                value: 1,
                label: "Vertex Normal",
            },
            PortSelectOption {
                value: 2,
                label: "Global X",
            },
            PortSelectOption {
                value: 3,
                label: "Global Y",
            },
            PortSelectOption {
                value: 4,
                label: "Global Z",
            },
            PortSelectOption {
                value: 5,
                label: "Custom Axis",
            },
        ];

        static EXTRUDE_LOWERING: [OpTemplate; 1] = [OpTemplate {
            op: OpCode::Extrude,
            inputs: &[0, 1, 2, 3, 4, 5],
            outputs: &[0],
        }];

        builder.register_node(NodeDef {
            id: NODE_MODELING_EDIT_EXTRUDE,
            metadata: NodeMetadata {
                label: "Extrude",
                description: "Extrude selected faces along a direction",
                category: CATEGORY_MODELING_EDIT,
                visible: None,
            },
            signature: NodeSignature {
                inputs: vec![
                    InputPort {
                        name: "Selection",
                        data_type: PortDataType::Selection,
                        default_value: None,
                        widget: None,
                        options: None,
                        attributes: None,
                    },
                    InputPort {
                        name: "Distance",
                        data_type: PortDataType::Float,
                        default_value: Some(PortDefaultValue::Float(1.0)),
                        widget: Some(PortInputWidget::Text),
                        options: None,
                        attributes: Some(PortAttributes::numeric(
                            None,
                            None,
                            Some(0.0),
                            Some(10.0),
                            Some(0.01),
                        )),
                    },
                    InputPort {
                        name: "Direction",
                        data_type: PortDataType::Int,
                        default_value: Some(PortDefaultValue::Int(0)),
                        widget: Some(PortInputWidget::Select),
                        options: Some(EXTRUDE_DIR_OPTIONS.to_vec()),
                        attributes: None,
                    },
                    InputPort {
                        name: "Axis",
                        data_type: PortDataType::Vec3,
                        default_value: Some(PortDefaultValue::Vec3([0., 1., 0.])),
                        widget: None,
                        options: None,
                        attributes: None,
                    },
                    InputPort {
                        name: "Create Caps",
                        data_type: PortDataType::Bool,
                        default_value: Some(PortDefaultValue::Bool(true)),
                        widget: None,
                        options: None,
                        attributes: None,
                    },
                    InputPort {
                        name: "Individual Faces",
                        data_type: PortDataType::Bool,
                        default_value: Some(PortDefaultValue::Bool(false)),
                        widget: None,
                        options: None,
                        attributes: None,
                    },
                ],
                outputs: vec![OutputPort {
                    name: "Mesh",
                    data_type: PortDataType::Mesh,
                }],
            },
            lowering: &EXTRUDE_LOWERING,
            view: ViewSemantics {
                display: DisplayBinding::Output { port: 0 },
                overlay: DisplayBinding::Output { port: 0 },
                pickable: false,
            },
            exec_policy: ExecutionPolicy::Incremental,
            geometry_requirements: GeometryRequirements {
                input_port: Some(0),
                topology: true,
                topology_geometry: true,
                ..GeometryRequirements::default()
            },
        });
    }
    {
        static INSET_LOWERING: [OpTemplate; 1] = [OpTemplate {
            op: OpCode::Inset,
            inputs: &[0, 1],
            outputs: &[0],
        }];

        builder.register_node(NodeDef {
            id: NODE_MODELING_EDIT_INSET,
            metadata: NodeMetadata {
                label: "Inset",
                description: "Inset selected loops",
                category: CATEGORY_MODELING_EDIT,
                visible: None,
            },
            signature: NodeSignature {
                inputs: vec![
                    InputPort {
                        name: "Selection",
                        data_type: PortDataType::Selection,
                        default_value: None,
                        widget: None,
                        options: None,
                        attributes: None,
                    },
                    InputPort {
                        name: "Distance",
                        data_type: PortDataType::Float,
                        default_value: Some(PortDefaultValue::Float(1.0)),
                        widget: Some(PortInputWidget::Text),
                        options: None,
                        attributes: Some(PortAttributes::numeric(
                            None,
                            None,
                            Some(0.0),
                            Some(10.0),
                            Some(0.01),
                        )),
                    },
                ],
                outputs: vec![OutputPort {
                    name: "Mesh",
                    data_type: PortDataType::Mesh,
                }],
            },
            lowering: &INSET_LOWERING,
            view: ViewSemantics {
                display: DisplayBinding::Output { port: 0 },
                overlay: DisplayBinding::Output { port: 0 },
                pickable: false,
            },
            exec_policy: ExecutionPolicy::Incremental,
            geometry_requirements: GeometryRequirements::default(),
        })
    }
    {
        static BEVEL_LOWERING: [OpTemplate; 1] = [OpTemplate {
            op: OpCode::Bevel,
            inputs: &[0, 1, 2, 3, 4],
            outputs: &[0],
        }];

        builder.register_node(NodeDef {
            id: NODE_MODELING_EDIT_BEVEL,
            metadata: NodeMetadata {
                label: "Bevel",
                description: "Bevel selected vertices, edges, or faces",
                category: CATEGORY_MODELING_EDIT,
                visible: None,
            },
            signature: NodeSignature {
                inputs: vec![
                    InputPort {
                        name: "Selection",
                        data_type: PortDataType::Selection,
                        default_value: None,
                        widget: None,
                        options: None,
                        attributes: None,
                    },
                    InputPort {
                        name: "Amount",
                        data_type: PortDataType::Float,
                        default_value: Some(PortDefaultValue::Float(0.1)),
                        widget: Some(PortInputWidget::Text),
                        options: None,
                        attributes: Some(PortAttributes::numeric(
                            None,
                            None,
                            Some(0.0),
                            Some(100.0),
                            Some(0.01),
                        )),
                    },
                    InputPort {
                        name: "Segments",
                        data_type: PortDataType::Int,
                        default_value: Some(PortDefaultValue::Int(1)),
                        widget: Some(PortInputWidget::Text),
                        options: None,
                        attributes: Some(PortAttributes::numeric(
                            None,
                            None,
                            Some(1.0),
                            Some(100.0),
                            Some(1.0),
                        )),
                    },
                    InputPort {
                        name: "Profile",
                        data_type: PortDataType::Float,
                        default_value: Some(PortDefaultValue::Float(0.5)),
                        widget: Some(PortInputWidget::Text),
                        options: None,
                        attributes: Some(PortAttributes::numeric(
                            None,
                            None,
                            Some(0.0),
                            Some(100.0),
                            Some(0.01),
                        )),
                    },
                    InputPort {
                        name: "Clamp Overlap",
                        data_type: PortDataType::Bool,
                        default_value: Some(PortDefaultValue::Bool(true)),
                        widget: None,
                        options: None,
                        attributes: None,
                    },
                ],
                outputs: vec![OutputPort {
                    name: "Mesh",
                    data_type: PortDataType::Mesh,
                }],
            },
            lowering: &BEVEL_LOWERING,
            view: ViewSemantics {
                display: DisplayBinding::Output { port: 0 },
                overlay: DisplayBinding::Output { port: 0 },
                pickable: false,
            },
            exec_policy: ExecutionPolicy::Incremental,
            geometry_requirements: GeometryRequirements::default(),
        });
    }
}
