use artemis_plugin_api::{
    DisplayBinding, ExecutionPolicy, NodeDeclaration, NodeEvalContext, Plugin, PluginContext,
    PluginError, PluginManifest, PluginResult, PortDataType, PortDeclaration, PortDefaultValue,
    PortRuntimeValue, ViewSemantics, register_plugin,
};

#[derive(Default)]
pub struct GltfPlugin {
    plugin_id: u32,
    opcode_base: u32,
}

impl Plugin for GltfPlugin {
    fn manifest(&self) -> PluginManifest {
        PluginManifest {
            id: "io.artemis.gltf",
            display_name: "GLTF",
            version: (0, 1, 0),
            author: "Artemis Team",
            description: "GLTF import/export",
            api_version_min: 1,
        }
    }

    fn on_register(&mut self, ctx: PluginContext) -> PluginResult<()> {
        self.plugin_id = ctx.plugin_id;
        self.opcode_base = ctx.opcode_base;
        Ok(())
    }

    fn node_declarations(&self) -> Vec<NodeDeclaration> {
        vec![NodeDeclaration {
            domain: "Geometry",
            name: "StepLoad",
            display_name: "Load GLTF File",
            category: "Import",
            inputs: &[
                PortDeclaration {
                    name: "file_path",
                    data_type: PortDataType::File,
                    optional: false,
                    default_value: None,
                },
                PortDeclaration {
                    name: "tessellation_quality",
                    data_type: PortDataType::Float,
                    optional: true,
                    default_value: Some(PortDefaultValue::Float(0.5)),
                },
                PortDeclaration {
                    name: "target_density",
                    data_type: PortDataType::String,
                    optional: true,
                    default_value: Some(PortDefaultValue::String("medium")),
                },
            ],
            outputs: &[
                PortDeclaration {
                    name: "mesh",
                    data_type: PortDataType::Mesh,
                    optional: false,
                    default_value: None,
                },
                PortDeclaration {
                    name: "meta_json",
                    data_type: PortDataType::String,
                    optional: false,
                    default_value: None,
                },
            ],
            view: ViewSemantics {
                display: DisplayBinding::Output { port: 0 },
                overlay: DisplayBinding::None,
                pickable: false,
            },
            exec_policy: ExecutionPolicy::Incremental,
            eval_fn: none,
        }]
    }

    fn handle_command(&mut self, command: &str, _payload: &[u8]) -> PluginResult<Vec<u8>> {
        match command {
            _ => Err(PluginError::Unsupported(command.to_string())),
        }
    }
}

fn none(
    _inputs: &[PortRuntimeValue],
    _ctx: &mut NodeEvalContext,
) -> PluginResult<Vec<PortRuntimeValue>> {
    Ok(vec![PortRuntimeValue::Mesh(
        artemis_plugin_api::MeshHandle(0),
    )])
}

register_plugin!(GltfPlugin);

#[doc(hidden)]
pub fn link_plugin() {}
