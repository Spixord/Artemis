mod ffi;

use artemis_plugin_api::{
    CollectionHandle, DisplayBinding, EntityHandle, ExecutionPolicy, NodeDeclaration,
    NodeEvalContext, Plugin, PluginContext, PluginError, PluginManifest, PluginResult,
    PortDataType, PortDeclaration, PortDefaultValue, PortRuntimeValue, ViewSemantics,
    register_plugin,
};
use ffi::ImportMeta;
use glam::{Mat3, Quat, Vec3};
use serde::Deserialize;
use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

#[derive(Default)]
pub struct StepImportPlugin {
    plugin_id: u32,
    opcode_base: u32,

    pending: Arc<Mutex<HashMap<u64, PendingAsset>>>,

    next_pending_id: AtomicU64,
}

struct PendingAsset {
    asset_id: u64,
    meta: ImportMeta,

    /// Native mesh handle per geometry-bearing XDE part.
    meshes: HashMap<u64, u64>,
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
                    name: "collection",
                    data_type: PortDataType::Collection,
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

                let mut meshes = HashMap::<u64, u64>::new();

                for part in &asset.meta.parts {
                    if !part.has_geometry {
                        continue;
                    }

                    let mesh_id = match ffi::tessellate_step_part(
                        &asset,
                        part.id,
                        req.quality.max(0.000001) as f64,
                        0.5,
                        false,
                        false,
                    ) {
                        Ok(id) => id,

                        Err(error) => {
                            free_pending_meshes(&meshes);
                            ffi::free_asset(asset.asset_id);

                            return Err(PluginError::Internal(error));
                        }
                    };

                    meshes.insert(part.id, mesh_id);
                }

                let local_id = self.next_pending_id();

                let meta = asset.meta.clone();

                self.pending
                    .lock()
                    .map_err(|_| {
                        free_pending_meshes(&meshes);
                        ffi::free_asset(asset.asset_id);

                        PluginError::Internal("pending asset lock poisoned".into())
                    })?
                    .insert(
                        local_id,
                        PendingAsset {
                            asset_id: asset.asset_id,
                            meta: meta.clone(),
                            meshes,
                        },
                    );

                let response = serde_json::json!({
                    "local_id": local_id,
                    "asset_id": asset.asset_id,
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

                let pending = self
                    .pending
                    .lock()
                    .map_err(|_| PluginError::Internal("pending asset lock poisoned".into()))?
                    .remove(&req.local_id);

                if let Some(pending) = pending {
                    for (_, mesh_id) in pending.meshes {
                        ffi::free_mesh(mesh_id);
                    }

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
                    .map_err(|_| PluginError::Internal("pending asset lock poisoned".into()))?
                    .remove(&req.local_id)
                    .ok_or_else(|| {
                        PluginError::ResourceNotFound(format!("preview {}", req.local_id))
                    })?;

                let mesh_ids: Vec<u64> = pending.meshes.values().copied().collect();

                let result = (|| {
                    let mut vertex_count = 0usize;
                    let mut face_count = 0usize;

                    for mesh_id in &mesh_ids {
                        let mesh = ffi::read_mesh(*mesh_id).map_err(PluginError::Internal)?;

                        vertex_count += mesh.positions.len();

                        face_count += mesh.indices.len() / 3;
                    }

                    let mut meta = pending.meta.clone();

                    meta.vertex_count = vertex_count;

                    meta.face_count = face_count;

                    let response = serde_json::json!({
                        "ok": true,
                        "local_id": req.local_id,
                        "apply_repair": req.apply_repair,
                        "vertex_count": vertex_count,
                        "face_count": face_count,
                        "meta": meta,
                    });

                    serde_json::to_vec(&response).map_err(|e| PluginError::Internal(e.to_string()))
                })();

                for mesh_id in mesh_ids {
                    ffi::free_mesh(mesh_id);
                }

                ffi::free_asset(pending.asset_id);

                result
            }

            _ => Err(PluginError::Unsupported(command.to_string())),
        }
    }
}

fn free_pending_meshes(meshes: &HashMap<u64, u64>) {
    for &mesh_id in meshes.values() {
        ffi::free_mesh(mesh_id);
    }
}

fn transform_to_scene(matrix: &[f64]) -> ([f32; 3], [f32; 4], [f32; 3]) {
    if matrix.len() < 12 {
        return ([0.0, 0.0, 0.0], [0.0, 0.0, 0.0, 1.0], [1.0, 1.0, 1.0]);
    }

    let translation = [matrix[3] as f32, matrix[7] as f32, matrix[11] as f32];

    let x = Vec3::new(matrix[0] as f32, matrix[4] as f32, matrix[8] as f32);

    let y = Vec3::new(matrix[1] as f32, matrix[5] as f32, matrix[9] as f32);

    let z = Vec3::new(matrix[2] as f32, matrix[6] as f32, matrix[10] as f32);

    let sx = x.length();
    let sy = y.length();
    let sz = z.length();

    let sx_safe = if sx > 1e-8 { sx } else { 1.0 };
    let sy_safe = if sy > 1e-8 { sy } else { 1.0 };
    let sz_safe = if sz > 1e-8 { sz } else { 1.0 };

    let rotation_matrix = Mat3::from_cols(x / sx_safe, y / sy_safe, z / sz_safe);

    let rotation = Quat::from_mat3(&rotation_matrix).normalize();

    (
        translation,
        [rotation.x, rotation.y, rotation.z, rotation.w],
        [sx_safe, sy_safe, sz_safe],
    )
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
        ffi::import_step_asset(&file_path, quality as f64).map_err(PluginError::Internal)?;

    let root_name = if imported.meta.file_name.is_empty() {
        "STEP Import"
    } else {
        imported.meta.file_name.as_str()
    };

    // The returned collection is the single
    // node-owned scene root for this import.
    let root = ctx.scene_allocator.alloc_collection(root_name, None);

    let mut collection_by_part = HashMap::<u64, CollectionHandle>::new();

    for part in imported.parts {
        let parent = if part.meta.parent_id == 0 {
            root
        } else {
            collection_by_part
                .get(&part.meta.parent_id)
                .copied()
                .ok_or_else(|| PluginError::NodeEval {
                    node_type: "StepLoad",
                    msg: format!(
                        "missing parent part {} for part {}",
                        part.meta.parent_id, part.meta.id
                    ),
                })?
        };

        // Assemblies and structural nodes become
        // collections. Actual geometry becomes an
        // object below its structural parent.
        if part.meta.is_assembly || !part.meta.has_geometry {
            let collection = ctx
                .scene_allocator
                .alloc_collection(&part.meta.name, Some(parent));

            ctx.scene_allocator
                .set_visible(EntityHandle::Collection(collection), part.meta.visible);

            collection_by_part.insert(part.meta.id, collection);

            continue;
        }

        let mesh_data = part.mesh.ok_or_else(|| PluginError::NodeEval {
            node_type: "StepLoad",
            msg: format!("geometry part {} has no mesh data", part.meta.id),
        })?;

        let mesh = ctx
            .mesh_allocator
            .alloc_mesh(mesh_data.positions, mesh_data.indices);

        let object = ctx
            .scene_allocator
            .alloc_object(&part.meta.name, Some(parent));

        ctx.scene_allocator.set_object_mesh(object, mesh);

        let (translation, rotation, scale) = transform_to_scene(&part.meta.world_transform);

        ctx.scene_allocator
            .set_object_transform(object, translation, rotation, scale);

        ctx.scene_allocator
            .set_visible(EntityHandle::Object(object), part.meta.visible);
    }

    let meta_json = serde_json::to_string(&imported.meta)
        .map_err(|error| PluginError::Internal(error.to_string()))?;

    Ok(vec![
        PortRuntimeValue::Collection(root),
        PortRuntimeValue::String(meta_json),
    ])
}
