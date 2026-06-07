mod ffi;

use artemis_plugin_api::{
    DisplayBinding, NodeDeclaration, NodeEvalContext, Plugin, PluginContext, PluginError,
    PluginManifest, PluginResult, PortDataType, PortDeclaration, PortDefaultValue,
    PortRuntimeValue, ViewSemantics, register_plugin,
};
use ffi::ImportMeta;
use serde::Deserialize;
use std::collections::HashMap;
use std::sync::{Arc, Mutex};

#[derive(Default)]
pub struct StepImportPlugin {
    plugin_id: u32,
    opcode_base: u32,
    pending: Arc<Mutex<HashMap<u64, PendingMesh>>>,
}

struct PendingMesh {
    vertices: Vec<[f32; 3]>,
    indices: Vec<u32>,
    meta: ImportMeta,
}

register_plugin!(StepImportPlugin);

#[doc(hidden)]
pub fn link_plugin() {}

impl Plugin for StepImportPlugin {
    fn manifest(&self) -> PluginManifest {
        PluginManifest {
            id: "io.artemis.step-import",
            display_name: "STEP / STL Importer",
            version: (0, 1, 0),
            author: "Artemis Team",
            description: "Imports STEP files for CAD-to-mesh workflow.",
            api_version_min: 1,
        }
    }

    fn on_register(&mut self, ctx: PluginContext) -> PluginResult<()> {
        self.plugin_id = ctx.plugin_id;
        self.opcode_base = ctx.opcode_base;
        Ok(())
    }

    fn node_declarations(&self) -> Vec<NodeDeclaration> {
        vec![
            NodeDeclaration {
                domain: "Geometry",
                name: "StepLoad",
                display_name: "Load CAD File",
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
                eval_fn: node_step_load,
            },
            NodeDeclaration {
                domain: "Geometry",
                name: "StepFinalize",
                display_name: "Finalize CAD Import",
                category: "Import",
                inputs: &[PortDeclaration {
                    name: "apply_repair",
                    data_type: PortDataType::Bool,
                    optional: true,
                    default_value: Some(PortDefaultValue::Bool(true)),
                }],
                outputs: &[PortDeclaration {
                    name: "mesh",
                    data_type: PortDataType::Mesh,
                    optional: false,
                    default_value: None,
                }],
                view: ViewSemantics {
                    display: DisplayBinding::Output { port: 0 },
                    overlay: DisplayBinding::None,
                    pickable: false,
                },
                eval_fn: node_step_finalize,
            },
        ]
    }

    fn handle_command(&mut self, command: &str, payload: &[u8]) -> PluginResult<Vec<u8>> {
        match command {
            "preview_file" => {
                #[derive(Deserialize)]
                struct Req {
                    #[serde(alias = "session_id")]
                    file_path: String,
                    quality: f32,
                }

                let req: Req = serde_json::from_slice(payload)
                    .map_err(|e| PluginError::Internal(e.to_string()))?;

                let imported = ffi::import_step_preview(&req.file_path, req.quality)
                    .map_err(PluginError::Internal)?;

                let local_id = {
                    let mut map = self.pending.lock().unwrap();
                    let id = map.len() as u64 + 1;
                    map.insert(
                        id,
                        PendingMesh {
                            vertices: imported.positions,
                            indices: imported.indices,
                            meta: imported.meta.clone(),
                        },
                    );
                    id
                };

                let resp = serde_json::json!({
                    "local_id": local_id,
                    "session_id": local_id,
                    "plugin_id": self.plugin_id,
                    "meta": imported.meta,
                });

                Ok(serde_json::to_vec(&resp).unwrap())
            }

            "discard_preview" => {
                #[derive(Deserialize)]
                struct Req {
                    #[serde(alias = "session_id")]
                    local_id: u64,
                }

                let req: Req = serde_json::from_slice(payload)
                    .map_err(|e| PluginError::Internal(e.to_string()))?;

                self.pending.lock().unwrap().remove(&req.local_id);
                Ok(br#"{"ok":true}"#.to_vec())
            }

            "finalize_preview" => {
                #[derive(Deserialize)]
                struct Req {
                    #[serde(alias = "session_id")]
                    local_id: u64,
                    #[serde(default)]
                    apply_repair: bool,
                }

                let req: Req = serde_json::from_slice(payload)
                    .map_err(|e| PluginError::Internal(e.to_string()))?;

                let mesh = self
                    .pending
                    .lock()
                    .unwrap()
                    .remove(&req.local_id)
                    .ok_or_else(|| {
                        PluginError::ResourceNotFound(format!("preview {}", req.local_id))
                    })?;

                let resp = serde_json::json!({
                    "ok": true,
                    "local_id": req.local_id,
                    "apply_repair": req.apply_repair,
                    "vertex_count": mesh.vertices.len(),
                    "index_count": mesh.indices.len(),
                    "meta": mesh.meta,
                });

                Ok(serde_json::to_vec(&resp).unwrap())
            }

            _ => Err(PluginError::Unsupported(command.to_string())),
        }
    }
}

fn node_step_load(
    inputs: &[PortRuntimeValue],
    ctx: &mut NodeEvalContext,
) -> PluginResult<Vec<PortRuntimeValue>> {
    let file_path = match inputs.get(0) {
        Some(PortRuntimeValue::String(s)) => s.clone(),
        _ => {
            return Err(PluginError::NodeEval {
                node_type: "StepLoad",
                msg: "missing file_path".into(),
            });
        }
    };

    let quality = match inputs.get(1) {
        Some(PortRuntimeValue::Float(f)) => *f,
        _ => 0.5,
    };

    let imported = ffi::import_step_preview(&file_path, quality).map_err(PluginError::Internal)?;

    let mesh = ctx
        .mesh_allocator
        .alloc_mesh(imported.positions, imported.indices);

    let meta_json =
        serde_json::to_string(&imported.meta).map_err(|e| PluginError::Internal(e.to_string()))?;

    Ok(vec![
        PortRuntimeValue::Mesh(mesh),
        PortRuntimeValue::String(meta_json),
    ])
}

fn node_step_finalize(
    inputs: &[PortRuntimeValue],
    _ctx: &mut NodeEvalContext,
) -> PluginResult<Vec<PortRuntimeValue>> {
    match inputs.get(0) {
        Some(PortRuntimeValue::Mesh(mesh)) => Ok(vec![PortRuntimeValue::Mesh(*mesh)]),
        _ => Err(PluginError::NodeEval {
            node_type: "StepFinalize",
            msg: "missing mesh input".into(),
        }),
    }
}
