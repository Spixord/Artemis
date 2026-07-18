use crate::core::domains::ids::{
    CATEGORY_GEOMETRY_IMAGE, CATEGORY_GEOMETRY_PRIMITIVE, CATEGORY_GEOMETRY_TRANSFORM,
    DOMAIN_GEOMETRY, NODE_GEOMETRY_IMAGE_REFERENCE, NODE_GEOMETRY_PRIMITIVE_CONE,
    NODE_GEOMETRY_PRIMITIVE_CUBE, NODE_GEOMETRY_PRIMITIVE_CYLINDER, NODE_GEOMETRY_PRIMITIVE_PLANE,
    NODE_GEOMETRY_PRIMITIVE_SPHERE, NODE_GEOMETRY_PRIMITIVE_TORUS,
    NODE_GEOMETRY_TRANSFORM_TRANSFORM,
};
use crate::core::nodes::gpu::shader::{ShaderDefinition, ShaderLayoutType};
use crate::core::nodes::types::{
    CategoryDef, DomainDef, InputPort, NodeDef, NodeMetadata, NodeSignature, OpCode, OpTemplate,
    OutputPort,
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
        });
        builder.register_shader(ShaderDefinition {
            opcode: OpCode::GenerateCube,
            source: include_str!("runtime/primitive/shaders/cube.wgsl"),
            layout: ShaderLayoutType::Geometry,
            entry_point: Some("main"),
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
                    },
                    InputPort {
                        name: "Height",
                        data_type: PortDataType::Float,
                        default_value: Some(PortDefaultValue::Float(2.0)),
                        widget: None,
                        options: None,
                    },
                    InputPort {
                        name: "X Segments",
                        data_type: PortDataType::Int,
                        default_value: Some(PortDefaultValue::Int(1)),
                        widget: None,
                        options: None,
                    },
                    InputPort {
                        name: "Y Segments",
                        data_type: PortDataType::Int,
                        default_value: Some(PortDefaultValue::Int(1)),
                        widget: None,
                        options: None,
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
        });
        builder.register_shader(ShaderDefinition {
            opcode: OpCode::GeneratePlane,
            source: include_str!("runtime/primitive/shaders/plane.wgsl"),
            layout: ShaderLayoutType::Geometry,
            entry_point: Some("main"),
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
                    },
                    InputPort {
                        name: "U Segments",
                        data_type: PortDataType::Int,
                        default_value: Some(PortDefaultValue::Int(24)),
                        widget: None,
                        options: None,
                    },
                    InputPort {
                        name: "V Segments",
                        data_type: PortDataType::Int,
                        default_value: Some(PortDefaultValue::Int(16)),
                        widget: None,
                        options: None,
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
        });
        builder.register_shader(ShaderDefinition {
            opcode: OpCode::GenerateSphere,
            source: include_str!("runtime/primitive/shaders/sphere.wgsl"),
            layout: ShaderLayoutType::Geometry,
            entry_point: Some("main"),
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
                    },
                    InputPort {
                        name: "Bottom Radius",
                        data_type: PortDataType::Float,
                        default_value: Some(PortDefaultValue::Float(1.0)),
                        widget: None,
                        options: None,
                    },
                    InputPort {
                        name: "Height",
                        data_type: PortDataType::Float,
                        default_value: Some(PortDefaultValue::Float(2.0)),
                        widget: None,
                        options: None,
                    },
                    InputPort {
                        name: "Radial Segments",
                        data_type: PortDataType::Int,
                        default_value: Some(PortDefaultValue::Int(24)),
                        widget: None,
                        options: None,
                    },
                    InputPort {
                        name: "Cap Top",
                        data_type: PortDataType::Bool,
                        default_value: Some(PortDefaultValue::Bool(true)),
                        widget: None,
                        options: None,
                    },
                    InputPort {
                        name: "Cap Bottom",
                        data_type: PortDataType::Bool,
                        default_value: Some(PortDefaultValue::Bool(true)),
                        widget: None,
                        options: None,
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
        });
        builder.register_shader(ShaderDefinition {
            opcode: OpCode::GenerateCylinder,
            source: include_str!("runtime/primitive/shaders/cylinder.wgsl"),
            layout: ShaderLayoutType::Geometry,
            entry_point: Some("main"),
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
                    },
                    InputPort {
                        name: "Height",
                        data_type: PortDataType::Float,
                        default_value: Some(PortDefaultValue::Float(2.0)),
                        widget: None,
                        options: None,
                    },
                    InputPort {
                        name: "Radial Segments",
                        data_type: PortDataType::Int,
                        default_value: Some(PortDefaultValue::Int(24)),
                        widget: None,
                        options: None,
                    },
                    InputPort {
                        name: "Cap Base",
                        data_type: PortDataType::Bool,
                        default_value: Some(PortDefaultValue::Bool(true)),
                        widget: None,
                        options: None,
                    },
                    InputPort {
                        name: "Cap Tip",
                        data_type: PortDataType::Bool,
                        default_value: Some(PortDefaultValue::Bool(false)),
                        widget: None,
                        options: None,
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
        });
        builder.register_shader(ShaderDefinition {
            opcode: OpCode::GenerateCone,
            source: include_str!("runtime/primitive/shaders/cylinder.wgsl"),
            layout: ShaderLayoutType::Geometry,
            entry_point: Some("main"),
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
                    },
                    InputPort {
                        name: "Minor Radius",
                        data_type: PortDataType::Float,
                        default_value: Some(PortDefaultValue::Float(0.25)),
                        widget: None,
                        options: None,
                    },
                    InputPort {
                        name: "Radial Segments",
                        data_type: PortDataType::Int,
                        default_value: Some(PortDefaultValue::Int(24)),
                        widget: None,
                        options: None,
                    },
                    InputPort {
                        name: "Tubular Segments",
                        data_type: PortDataType::Int,
                        default_value: Some(PortDefaultValue::Int(16)),
                        widget: None,
                        options: None,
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
        });
        builder.register_shader(ShaderDefinition {
            opcode: OpCode::GenerateTorus,
            source: include_str!("runtime/primitive/shaders/torus.wgsl"),
            layout: ShaderLayoutType::Geometry,
            entry_point: Some("main"),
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
                    },
                    InputPort {
                        name: "Translate",
                        data_type: PortDataType::Vec3,
                        default_value: Some(PortDefaultValue::Vec3([0.0, 0.0, 0.0])),
                        widget: None,
                        options: None,
                    },
                    InputPort {
                        name: "Rotate",
                        data_type: PortDataType::Vec3,
                        default_value: Some(PortDefaultValue::Vec3([0.0, 0.0, 0.0])),
                        widget: None,
                        options: None,
                    },
                    InputPort {
                        name: "Scale",
                        data_type: PortDataType::Vec3,
                        default_value: Some(PortDefaultValue::Vec3([1.0, 1.0, 1.0])),
                        widget: None,
                        options: None,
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
                },
                InputPort {
                    name: "Width",
                    data_type: PortDataType::Float,
                    default_value: Some(PortDefaultValue::Float(2.0)),
                    widget: None,
                    options: None,
                },
                InputPort {
                    name: "Height",
                    data_type: PortDataType::Float,
                    default_value: Some(PortDefaultValue::Float(2.0)),
                    widget: None,
                    options: None,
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
                },
                InputPort {
                    name: "Opacity",
                    data_type: PortDataType::Float,
                    default_value: Some(PortDefaultValue::Float(1.0)),
                    widget: None,
                    options: None,
                },
                InputPort {
                    name: "Depth Test",
                    data_type: PortDataType::Bool,
                    default_value: Some(PortDefaultValue::Bool(false)),
                    widget: None,
                    options: None,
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
    });
}
