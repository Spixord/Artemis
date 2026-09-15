mod ffi;

use artemis_plugin_api::{
    DisplayBinding, ExecutionPolicy, NodeDeclaration, NodeEvalContext, Plugin, PluginContext,
    PluginError, PluginManifest, PluginResult, PortDataType, PortDeclaration, PortDefaultValue,
    PortRuntimeValue, ViewSemantics, register_plugin,
};
use ffi::ImportMeta;
use serde::Deserialize;
use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

#[derive(Default)]
pub struct StepImportPlugin {
    plugin_id: u32,
    opcode_base: u32,

    pending: Arc<Mutex<HashMap<u64, PendingMesh>>>,

    next_pending_id: AtomicU64,
}

struct PendingMesh {
    asset_id: u64,
    mesh_id: u64,
    meta: ImportMeta,
}

register_plugin!(StepImportPlugin);

#[doc(hidden)]
pub fn link_plugin() {}

impl StepImportPlugin {
    fn next_pending_id(&self) -> u64 {
        self.next_pending_id.fetch_add(1, Ordering::Relaxed) + 1
    }
}

impl Plugin for StepImportPlugin {
    fn manifest(&self) -> PluginManifest {
        PluginManifest {
            id: "io.artemis.cad",
            display_name: "CAD Utilities",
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
        vec![NodeDeclaration {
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
                    name: "object",
                    data_type: PortDataType::Object,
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
                overlay: DisplayBinding::Output { port: 0 },
                pickable: false,
            },
            exec_policy: ExecutionPolicy::Incremental,
            eval_fn: node_step_load,
        }]
    }

    fn handle_command(&mut self, command: &str, payload: &[u8]) -> PluginResult<Vec<u8>> {
        match command {
            "preview_file" => {
                #[derive(Deserialize)]
                struct Req {
                    #[serde(alias = "session_id")]
                    file_path: String,

                    #[serde(default = "default_quality")]
                    quality: f32,
                }

                fn default_quality() -> f32 {
                    0.5
                }

                let req: Req = serde_json::from_slice(payload)
                    .map_err(|e| PluginError::Internal(e.to_string()))?;

                let asset = ffi::load_step_asset(&req.file_path).map_err(PluginError::Internal)?;

                let mesh_result = ffi::tessellate_step_asset(
                    &asset,
                    req.quality.max(0.000001) as f64,
                    0.5,
                    false,
                    false,
                );

                let mesh_id = match mesh_result {
                    Ok(id) => id,

                    Err(error) => {
                        ffi::free_asset(asset.asset_id);

                        return Err(PluginError::Internal(error));
                    }
                };

                let local_id = self.next_pending_id();

                let mut meta = asset.meta.clone();

                // Geometry counts can be queried without
                // transferring geometry.
                //
                // We do this through read_mesh metadata only
                // later when needed. Keep zero for now.
                meta.vertex_count = 0;
                meta.face_count = 0;

                self.pending.lock().unwrap().insert(
                    local_id,
                    PendingMesh {
                        asset_id: asset.asset_id,
                        mesh_id,
                        meta: meta.clone(),
                    },
                );

                let response = serde_json::json!({
                    "local_id": local_id,
                    "asset_id": asset.asset_id,
                    "mesh_id": mesh_id,
                    "meta": meta,
                });

                serde_json::to_vec(&response).map_err(|e| PluginError::Internal(e.to_string()))
            }

            "discard_preview" => {
                #[derive(Deserialize)]
                struct Req {
                    #[serde(alias = "session_id")]
                    local_id: u64,
                }

                let req: Req = serde_json::from_slice(payload)
                    .map_err(|e| PluginError::Internal(e.to_string()))?;

                let pending = self.pending.lock().unwrap().remove(&req.local_id);

                if let Some(pending) = pending {
                    ffi::free_mesh(pending.mesh_id);

                    ffi::free_asset(pending.asset_id);
                }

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

                let pending = self
                    .pending
                    .lock()
                    .unwrap()
                    .remove(&req.local_id)
                    .ok_or_else(|| {
                        PluginError::ResourceNotFound(format!("preview {}", req.local_id))
                    })?;

                let mut meta = pending.meta.clone();

                // Pull geometry only at finalization.
                let imported =
                    ffi::read_mesh(pending.mesh_id, meta.clone()).map_err(PluginError::Internal);

                ffi::free_mesh(pending.mesh_id);

                ffi::free_asset(pending.asset_id);

                let imported = imported?;

                meta = imported.meta;

                let response = serde_json::json!({
                    "ok": true,
                    "local_id": req.local_id,
                    "apply_repair": req.apply_repair,
                    "vertex_count": meta.vertex_count,
                    "face_count": meta.face_count,
                    "meta": meta,
                });

                serde_json::to_vec(&response).map_err(|e| PluginError::Internal(e.to_string()))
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
        Some(PortRuntimeValue::String(s)) if !s.is_empty() => s.clone(),

        _ => {
            return Err(PluginError::NodeEval {
                node_type: "StepLoad",
                msg: "missing STEP asset".into(),
            });
        }
    };

    let quality = match inputs.get(1) {
        Some(PortRuntimeValue::Float(value)) => *value,

        _ => 0.5,
    };

    let imported =
        ffi::import_step_preview(&file_path, quality as f64).map_err(PluginError::Internal)?;

    let mesh = ctx
        .mesh_allocator
        .alloc_mesh(imported.positions, imported.indices);

    let object = ctx.object_allocator.alloc_object(mesh);

    ctx.object_allocator.set_object_mesh(object, mesh);

    let meta_json =
        serde_json::to_string(&imported.meta).map_err(|e| PluginError::Internal(e.to_string()))?;

    Ok(vec![
        PortRuntimeValue::Object(object),
        PortRuntimeValue::String(meta_json),
    ])
}
