use crate::core::domains::ids::{
    CATEGORY_GEOMETRY_IMAGE, CATEGORY_GEOMETRY_PRIMITIVE, CATEGORY_GEOMETRY_TRANSFORM,
    DOMAIN_GEOMETRY, NODE_GEOMETRY_IMAGE_REFERENCE, NODE_GEOMETRY_PRIMITIVE_CONE,
    NODE_GEOMETRY_PRIMITIVE_CUBE, NODE_GEOMETRY_PRIMITIVE_CYLINDER, NODE_GEOMETRY_PRIMITIVE_PLANE,
    NODE_GEOMETRY_PRIMITIVE_SPHERE, NODE_GEOMETRY_PRIMITIVE_TORUS,
    NODE_GEOMETRY_TRANSFORM_TRANSFORM,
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

pub fn register_geometry_ops(reg: &mut OpRegistry) {
    runtime::register_geometry_ops(reg);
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
        id: CATEGORY_GEOMETRY_PRIMITIVE,
        domain: DOMAIN_GEOMETRY,
        parents: vec![],
        name: "Primitive",
        description: "Basic shapes",
    });

    builder.register_category(CategoryDef {
        id: CATEGORY_GEOMETRY_TRANSFORM,
        domain: DOMAIN_GEOMETRY,
        parents: vec![],
        name: "Transform",
        description: "Geometry Transformation",
    })
}

pub fn register_geometry_nodes(builder: &mut CoreRegistryBuilder) {
    // Cube
    {
        static LO: [OpTemplate; 1] = [OpTemplate {
            op: OpCode::GenerateCube,
            inputs: &[0],
            outputs: &[0],
        }];
        builder.register_node(NodeDef {
            id: NODE_GEOMETRY_PRIMITIVE_CUBE,
            metadata: NodeMetadata {
                label: "Cube",
                description: "Generate a cube primitive",
                category: CATEGORY_GEOMETRY_PRIMITIVE,
                visible: None,
            },
            signature: NodeSignature {
                inputs: vec![InputPort {
                    name: "Size",
                    data_type: PortDataType::Float,
                    default_value: Some(PortDefaultValue::Float(2.0)),
                    widget: None,
                    options: None,
                    attributes: Some(PortAttributes::numeric(
                        Some(0.001),
                        Some(1000.0),
                        Some(0.0),
                        Some(10.0),
                        Some(0.01),
                    )),
                }],
                outputs: vec![OutputPort {
                    name: "Object",
                    data_type: PortDataType::Object,
                }],
            },
            lowering: &LO,
            view: ViewSemantics {
                display: DisplayBinding::Output { port: 0 },
                overlay: DisplayBinding::Output { port: 0 },
                pickable: false,
            },
            exec_policy: ExecutionPolicy::Incremental,
            geometry_requirements: GeometryRequirements::default(),
        });
    }

    // Plane
    {
        static LO: [OpTemplate; 1] = [OpTemplate {
            op: OpCode::GeneratePlane,
            inputs: &[0, 1, 2, 3],
            outputs: &[0],
        }];
        builder.register_node(NodeDef {
            id: NODE_GEOMETRY_PRIMITIVE_PLANE,
            metadata: NodeMetadata {
                label: "Plane",
                description: "Generate a subdivided plane",
                category: CATEGORY_GEOMETRY_PRIMITIVE,
                visible: None,
            },
            signature: NodeSignature {
                inputs: vec![
                    InputPort {
                        name: "Width",
                        data_type: PortDataType::Float,
                        default_value: Some(PortDefaultValue::Float(2.0)),
                        widget: None,
                        options: None,
                        attributes: Some(PortAttributes::numeric(
                            Some(0.001),
                            Some(1000.0),
                            Some(0.0),
                            Some(10.0),
                            Some(0.01),
                        )),
                    },
                    InputPort {
                        name: "Height",
                        data_type: PortDataType::Float,
                        default_value: Some(PortDefaultValue::Float(2.0)),
                        widget: None,
                        options: None,
                        attributes: Some(PortAttributes::numeric(
                            Some(0.001),
                            Some(1000.0),
                            Some(0.0),
                            Some(10.0),
                            Some(0.01),
                        )),
                    },
                    InputPort {
                        name: "X Segments",
                        data_type: PortDataType::Int,
                        default_value: Some(PortDefaultValue::Int(1)),
                        widget: None,
                        options: None,
                        attributes: Some(PortAttributes::numeric(
                            Some(1.0),
                            Some(1000.0),
                            Some(1.0),
                            Some(20.0),
                            Some(1.0),
                        )),
                    },
                    InputPort {
                        name: "Y Segments",
                        data_type: PortDataType::Int,
                        default_value: Some(PortDefaultValue::Int(1)),
                        widget: None,
                        options: None,
                        attributes: Some(PortAttributes::numeric(
                            Some(1.0),
                            Some(1000.0),
                            Some(1.0),
                            Some(20.0),
                            Some(1.0),
                        )),
                    },
                ],
                outputs: vec![OutputPort {
                    name: "Object",
                    data_type: PortDataType::Object,
                }],
            },
            lowering: &LO,
            view: ViewSemantics {
                display: DisplayBinding::Output { port: 0 },
                overlay: DisplayBinding::Output { port: 0 },
                pickable: false,
            },
            exec_policy: ExecutionPolicy::Incremental,
            geometry_requirements: GeometryRequirements::default(),
        });
    }

    // Sphere
    {
        static LO: [OpTemplate; 1] = [OpTemplate {
            op: OpCode::GenerateSphere,
            inputs: &[0, 1, 2],
            outputs: &[0],
        }];
        builder.register_node(NodeDef {
            id: NODE_GEOMETRY_PRIMITIVE_SPHERE,
            metadata: NodeMetadata {
                label: "Sphere",
                description: "Generate a UV sphere",
                category: CATEGORY_GEOMETRY_PRIMITIVE,
                visible: None,
            },
            signature: NodeSignature {
                inputs: vec![
                    InputPort {
                        name: "Radius",
                        data_type: PortDataType::Float,
                        default_value: Some(PortDefaultValue::Float(1.0)),
                        widget: None,
                        options: None,
                        attributes: Some(PortAttributes::numeric(
                            Some(0.001),
                            Some(1000.0),
                            Some(0.0),
                            Some(10.0),
                            Some(0.01),
                        )),
                    },
                    InputPort {
                        name: "U Segments",
                        data_type: PortDataType::Int,
                        default_value: Some(PortDefaultValue::Int(24)),
                        widget: None,
                        options: None,
                        attributes: Some(PortAttributes::numeric(
                            Some(3.0),
                            Some(1024.0),
                            Some(8.0),
                            Some(64.0),
                            Some(1.0),
                        )),
                    },
                    InputPort {
                        name: "V Segments",
                        data_type: PortDataType::Int,
                        default_value: Some(PortDefaultValue::Int(16)),
                        widget: None,
                        options: None,
                        attributes: Some(PortAttributes::numeric(
                            Some(2.0),
                            Some(1024.0),
                            Some(8.0),
                            Some(64.0),
                            Some(1.0),
                        )),
                    },
                ],
                outputs: vec![OutputPort {
                    name: "Object",
                    data_type: PortDataType::Object,
                }],
            },
            lowering: &LO,
            view: ViewSemantics {
                display: DisplayBinding::Output { port: 0 },
                overlay: DisplayBinding::Output { port: 0 },
                pickable: false,
            },
            exec_policy: ExecutionPolicy::Incremental,
            geometry_requirements: GeometryRequirements::default(),
        });
    }

    // Cylinder
    {
        static LO: [OpTemplate; 1] = [OpTemplate {
            op: OpCode::GenerateCylinder,
            inputs: &[0, 1, 2, 3, 4, 5],
            outputs: &[0],
        }];
        builder.register_node(NodeDef {
            id: NODE_GEOMETRY_PRIMITIVE_CYLINDER,
            metadata: NodeMetadata {
                label: "Cylinder",
                description: "Generate a cylinder",
                category: CATEGORY_GEOMETRY_PRIMITIVE,
                visible: None,
            },
            signature: NodeSignature {
                inputs: vec![
                    InputPort {
                        name: "Top Radius",
                        data_type: PortDataType::Float,
                        default_value: Some(PortDefaultValue::Float(1.0)),
                        widget: None,
                        options: None,
                        attributes: Some(PortAttributes::numeric(
                            Some(0.0),
                            Some(1000.0),
                            Some(0.0),
                            Some(10.0),
                            Some(0.01),
                        )),
                    },
                    InputPort {
                        name: "Bottom Radius",
                        data_type: PortDataType::Float,
                        default_value: Some(PortDefaultValue::Float(1.0)),
                        widget: None,
                        options: None,
                        attributes: Some(PortAttributes::numeric(
                            Some(0.0),
                            Some(1000.0),
                            Some(0.0),
                            Some(10.0),
                            Some(0.01),
                        )),
                    },
                    InputPort {
                        name: "Height",
                        data_type: PortDataType::Float,
                        default_value: Some(PortDefaultValue::Float(2.0)),
                        widget: None,
                        options: None,
                        attributes: Some(PortAttributes::numeric(
                            Some(0.001),
                            Some(1000.0),
                            Some(0.0),
                            Some(10.0),
                            Some(0.01),
                        )),
                    },
                    InputPort {
                        name: "Radial Segments",
                        data_type: PortDataType::Int,
                        default_value: Some(PortDefaultValue::Int(24)),
                        widget: None,
                        options: None,
                        attributes: Some(PortAttributes::numeric(
                            Some(3.0),
                            Some(1024.0),
                            Some(8.0),
                            Some(64.0),
                            Some(1.0),
                        )),
                    },
                    InputPort {
                        name: "Cap Top",
                        data_type: PortDataType::Bool,
                        default_value: Some(PortDefaultValue::Bool(true)),
                        widget: None,
                        options: None,
                        attributes: None,
                    },
                    InputPort {
                        name: "Cap Bottom",
                        data_type: PortDataType::Bool,
                        default_value: Some(PortDefaultValue::Bool(true)),
                        widget: None,
                        options: None,
                        attributes: None,
                    },
                ],
                outputs: vec![OutputPort {
                    name: "",
                    data_type: PortDataType::Object,
                }],
            },
            lowering: &LO,
            view: ViewSemantics {
                display: DisplayBinding::Output { port: 0 },
                overlay: DisplayBinding::Output { port: 0 },
                pickable: false,
            },
            exec_policy: ExecutionPolicy::Incremental,
            geometry_requirements: GeometryRequirements::default(),
        });
    }

    // Cone
    {
        static LO: [OpTemplate; 1] = [OpTemplate {
            op: OpCode::GenerateCone,
            inputs: &[0, 1, 2, 3, 4],
            outputs: &[0],
        }];
        builder.register_node(NodeDef {
            id: NODE_GEOMETRY_PRIMITIVE_CONE,
            metadata: NodeMetadata {
                label: "Cone",
                description: "Generate a cone",
                category: CATEGORY_GEOMETRY_PRIMITIVE,
                visible: None,
            },
            signature: NodeSignature {
                inputs: vec![
                    InputPort {
                        name: "Radius",
                        data_type: PortDataType::Float,
                        default_value: Some(PortDefaultValue::Float(1.0)),
                        widget: None,
                        options: None,
                        attributes: Some(PortAttributes::numeric(
                            Some(0.0),
                            Some(1000.0),
                            Some(0.0),
                            Some(10.0),
                            Some(0.01),
                        )),
                    },
                    InputPort {
                        name: "Height",
                        data_type: PortDataType::Float,
                        default_value: Some(PortDefaultValue::Float(2.0)),
                        widget: None,
                        options: None,
                        attributes: Some(PortAttributes::numeric(
                            Some(0.001),
                            Some(1000.0),
                            Some(0.0),
                            Some(10.0),
                            Some(0.01),
                        )),
                    },
                    InputPort {
                        name: "Radial Segments",
                        data_type: PortDataType::Int,
                        default_value: Some(PortDefaultValue::Int(24)),
                        widget: None,
                        options: None,
                        attributes: Some(PortAttributes::numeric(
                            Some(3.0),
                            Some(1024.0),
                            Some(8.0),
                            Some(64.0),
                            Some(1.0),
                        )),
                    },
                    InputPort {
                        name: "Cap Base",
                        data_type: PortDataType::Bool,
                        default_value: Some(PortDefaultValue::Bool(true)),
                        widget: None,
                        options: None,
                        attributes: None,
                    },
                    InputPort {
                        name: "Cap Tip",
                        data_type: PortDataType::Bool,
                        default_value: Some(PortDefaultValue::Bool(false)),
                        widget: None,
                        options: None,
                        attributes: None,
                    },
                ],
                outputs: vec![OutputPort {
                    name: "Object",
                    data_type: PortDataType::Object,
                }],
            },
            lowering: &LO,
            view: ViewSemantics {
                display: DisplayBinding::Output { port: 0 },
                overlay: DisplayBinding::Output { port: 0 },
                pickable: false,
            },
            exec_policy: ExecutionPolicy::Incremental,
            geometry_requirements: GeometryRequirements::default(),
        });
    }

    // Torus
    {
        static LO: [OpTemplate; 1] = [OpTemplate {
            op: OpCode::GenerateTorus,
            inputs: &[0, 1, 2, 3],
            outputs: &[0],
        }];
        builder.register_node(NodeDef {
            id: NODE_GEOMETRY_PRIMITIVE_TORUS,
            metadata: NodeMetadata {
                label: "Torus",
                description: "Generate a torus",
                category: CATEGORY_GEOMETRY_PRIMITIVE,
                visible: None,
            },
            signature: NodeSignature {
                inputs: vec![
                    InputPort {
                        name: "Major Radius",
                        data_type: PortDataType::Float,
                        default_value: Some(PortDefaultValue::Float(1.0)),
                        widget: None,
                        options: None,
                        attributes: Some(PortAttributes::numeric(
                            Some(0.001),
                            Some(1000.0),
                            Some(0.0),
                            Some(10.0),
                            Some(0.01),
                        )),
                    },
                    InputPort {
                        name: "Minor Radius",
                        data_type: PortDataType::Float,
                        default_value: Some(PortDefaultValue::Float(0.25)),
                        widget: None,
                        options: None,
                        attributes: Some(PortAttributes::numeric(
                            Some(0.001),
                            Some(500.0),
                            Some(0.0),
                            Some(2.0),
                            Some(0.01),
                        )),
                    },
                    InputPort {
                        name: "Radial Segments",
                        data_type: PortDataType::Int,
                        default_value: Some(PortDefaultValue::Int(24)),
                        widget: None,
                        options: None,
                        attributes: Some(PortAttributes::numeric(
                            Some(3.0),
                            Some(1024.0),
                            Some(8.0),
                            Some(64.0),
                            Some(1.0),
                        )),
                    },
                    InputPort {
                        name: "Tubular Segments",
                        data_type: PortDataType::Int,
                        default_value: Some(PortDefaultValue::Int(16)),
                        widget: None,
                        options: None,
                        attributes: Some(PortAttributes::numeric(
                            Some(3.0),
                            Some(1024.0),
                            Some(8.0),
                            Some(64.0),
                            Some(1.0),
                        )),
                    },
                ],
                outputs: vec![OutputPort {
                    name: "Object",
                    data_type: PortDataType::Object,
                }],
            },
            lowering: &LO,
            view: ViewSemantics {
                display: DisplayBinding::Output { port: 0 },
                overlay: DisplayBinding::Output { port: 0 },
                pickable: false,
            },
            exec_policy: ExecutionPolicy::Incremental,
            geometry_requirements: GeometryRequirements::default(),
        });
    }

    {
        static TRANSFORM_LOWERING: [OpTemplate; 1] = [OpTemplate {
            op: OpCode::Transform,
            inputs: &[0, 1, 2, 3, 4, 5, 6],
            outputs: &[0],
        }];
        builder.register_node(NodeDef {
            id: NODE_GEOMETRY_TRANSFORM_TRANSFORM,
            metadata: NodeMetadata {
                label: "Transform",
                description: "Transform geometry",
                category: CATEGORY_GEOMETRY_TRANSFORM,
                visible: None,
            },
            signature: NodeSignature {
                inputs: vec![
                    InputPort {
                        name: "Object",
                        data_type: PortDataType::Object,
                        default_value: None,
                        widget: None,
                        options: None,
                        attributes: None,
                    },
                    InputPort {
                        name: "Translate",
                        data_type: PortDataType::Vec3,
                        default_value: Some(PortDefaultValue::Vec3([0.0, 0.0, 0.0])),
                        widget: None,
                        options: None,
                        attributes: Some(PortAttributes::numeric(
                            Some(0.0),
                            Some(1.0),
                            Some(0.0),
                            Some(1024.0),
                            Some(0.01),
                        )),
                    },
                    InputPort {
                        name: "Rotate",
                        data_type: PortDataType::Vec3,
                        default_value: Some(PortDefaultValue::Vec3([0.0, 0.0, 0.0])),
                        widget: None,
                        options: None,
                        attributes: Some(PortAttributes::numeric(
                            Some(0.0),
                            Some(1024.0),
                            Some(0.0),
                            Some(1024.0),
                            Some(1.0),
                        )),
                    },
                    InputPort {
                        name: "Scale",
                        data_type: PortDataType::Vec3,
                        default_value: Some(PortDefaultValue::Vec3([1.0, 1.0, 1.0])),
                        widget: None,
                        options: None,
                        attributes: Some(PortAttributes::numeric(
                            Some(0.0),
                            Some(1024.0),
                            Some(0.0),
                            Some(1024.0),
                            Some(1.0),
                        )),
                    },
                ],
                outputs: vec![OutputPort {
                    name: "Object",
                    data_type: PortDataType::Object,
                }],
            },
            lowering: &TRANSFORM_LOWERING,
            view: ViewSemantics {
                display: DisplayBinding::Output { port: 0 },
                overlay: DisplayBinding::Output { port: 0 },
                pickable: false,
            },
            exec_policy: ExecutionPolicy::Incremental,
            geometry_requirements: GeometryRequirements::default(),
        })
    }

    static LO: [OpTemplate; 1] = [OpTemplate {
        op: OpCode::ReferenceImage,
        inputs: &[0, 1, 2, 3, 4, 5],
        outputs: &[0],
    }];

    builder.register_node(NodeDef {
        id: NODE_GEOMETRY_IMAGE_REFERENCE,
        metadata: NodeMetadata {
            label: "Reference Image",
            description: "Import an image and place it on a plane",
            category: CATEGORY_GEOMETRY_IMAGE,
            visible: None,
        },
        signature: NodeSignature {
            inputs: vec![
                InputPort {
                    name: "File",
                    data_type: PortDataType::File,
                    default_value: None,
                    widget: None,
                    options: None,
                    attributes: None,
                },
                InputPort {
                    name: "Width",
                    data_type: PortDataType::Float,
                    default_value: Some(PortDefaultValue::Float(2.0)),
                    widget: None,
                    options: None,
                    attributes: None,
                },
                InputPort {
                    name: "Height",
                    data_type: PortDataType::Float,
                    default_value: Some(PortDefaultValue::Float(2.0)),
                    widget: None,
                    options: None,
                    attributes: None,
                },
                InputPort {
                    name: "Fit Mode",
                    data_type: PortDataType::Int,
                    default_value: Some(PortDefaultValue::Int(0)),
                    widget: Some(PortInputWidget::Select),
                    options: Some(vec![
                        PortSelectOption {
                            value: 0,
                            label: "Auto",
                        },
                        PortSelectOption {
                            value: 1,
                            label: "Contain",
                        },
                        PortSelectOption {
                            value: 2,
                            label: "Exact",
                        },
                    ]),
                    attributes: None,
                },
                InputPort {
                    name: "Opacity",
                    data_type: PortDataType::Float,
                    default_value: Some(PortDefaultValue::Float(1.0)),
                    widget: None,
                    options: None,
                    attributes: None,
                },
                InputPort {
                    name: "Depth Test",
                    data_type: PortDataType::Bool,
                    default_value: Some(PortDefaultValue::Bool(false)),
                    widget: None,
                    options: None,
                    attributes: None,
                },
            ],
            outputs: vec![OutputPort {
                name: "Object",
                data_type: PortDataType::Object,
            }],
        },
        lowering: &LO,
        view: ViewSemantics {
            display: DisplayBinding::Output { port: 0 },
            overlay: DisplayBinding::Output { port: 0 },
            pickable: false,
        },
        exec_policy: ExecutionPolicy::Incremental,
        geometry_requirements: GeometryRequirements::default(),
    });
}
