mod ffi;

use artemis_plugin_api::{
    DisplayBinding, EntityHandle, ExecutionPolicy, NodeDeclaration, NodeEvalContext, Plugin,
    PluginContext, PluginError, PluginManifest, PluginResult, PortDataType, PortDeclaration,
    PortRuntimeValue, ViewSemantics, register_plugin,
};
use ffi::ImportMeta;
use glam::{Mat3, Quat, Vec3};
use serde::Deserialize;
use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};

#[derive(Default)]
pub struct StepImportPlugin {
    plugin_id: u32,
    opcode_base: u32,
}

struct PendingAsset {
    meta: ImportMeta,
    meshes: HashMap<u64, ffi::ImportedMesh>,
}

register_plugin!(StepImportPlugin);

static PENDING: LazyLock<Mutex<HashMap<String, PendingAsset>>> = LazyLock::new(Default::default);

#[doc(hidden)]
pub fn link_plugin() {}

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
            name: "StepPart",
            display_name: "Step Part",
            category: "Import",
            inputs: &[
                PortDeclaration {
                    name: "source",
                    data_type: PortDataType::String,
                    optional: false,
                    default_value: None,
                },
                PortDeclaration {
                    name: "part_id",
                    data_type: PortDataType::Int,
                    optional: false,
                    default_value: None,
                },
            ],
            outputs: &[PortDeclaration {
                name: "object",
                data_type: PortDataType::Object,
                optional: false,
                default_value: None,
            }],

            view: ViewSemantics {
                display: DisplayBinding::Output { port: 0 },
                overlay: DisplayBinding::Output { port: 0 },
                pickable: true,
            },
            exec_policy: ExecutionPolicy::Incremental,
            eval_fn: node_step_part,
        }]
    }

    fn handle_command(&mut self, command: &str, payload: &[u8]) -> PluginResult<Vec<u8>> {
        match command {
            "register_preview" => {
                let (source_id, meta, meshes) =
                    ffi::decode_envelope(payload).map_err(PluginError::Internal)?;

                if source_id.is_empty() {
                    return Err(PluginError::Internal("missing source_id".into()));
                }

                PENDING
                    .lock()
                    .map_err(|_| PluginError::Internal("pending asset lock poisoned".into()))?
                    .insert(source_id, PendingAsset { meta, meshes });

                Ok(br#"{"ok":true}"#.to_vec())
            }

            "discard_preview" => {
                #[derive(Deserialize)]
                struct Req {
                    source_id: String,
                }

                let req: Req = serde_json::from_slice(payload)
                    .map_err(|e| PluginError::Internal(e.to_string()))?;

                let _ = PENDING
                    .lock()
                    .map_err(|_| PluginError::Internal("pending asset lock poisoned".into()))?
                    .remove(&req.source_id);

                Ok(br#"{"ok":true}"#.to_vec())
            }

            "finalize_preview" => {
                #[derive(Deserialize)]
                struct Req {
                    source_id: String,

                    #[serde(default)]
                    apply_repair: bool,
                }

                let req: Req = serde_json::from_slice(payload)
                    .map_err(|e| PluginError::Internal(e.to_string()))?;

                let pending = PENDING
                    .lock()
                    .map_err(|_| PluginError::Internal("pending asset lock poisoned".into()))?
                    .remove(&req.source_id)
                    .ok_or_else(|| {
                        PluginError::ResourceNotFound(format!("preview {}", req.source_id))
                    })?;

                let vertex_count: usize = pending
                    .meshes
                    .values()
                    .map(|mesh| mesh.positions.len())
                    .sum();

                let face_count: usize = pending
                    .meshes
                    .values()
                    .map(|mesh| mesh.indices.len() / 3)
                    .sum();

                let mut meta = pending.meta;
                meta.vertex_count = vertex_count;
                meta.face_count = face_count;

                let response = serde_json::json!({
                    "ok": true,
                    "source_id": req.source_id,
                    "apply_repair": req.apply_repair,
                    "vertex_count": vertex_count,
                    "face_count": face_count,
                    "meta": meta,
                });

                serde_json::to_vec(&response).map_err(|e| PluginError::Internal(e.to_string()))
            }

            _ => Err(PluginError::Unsupported(command.to_string())),
        }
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

fn step_part_error(msg: impl Into<String>) -> PluginError {
    PluginError::NodeEval {
        node_type: "StepPart",
        msg: msg.into(),
    }
}

fn source_input(inputs: &[PortRuntimeValue]) -> PluginResult<String> {
    match inputs.first() {
        Some(PortRuntimeValue::String(value)) if !value.is_empty() => Ok(value.clone()),
        _ => Err(step_part_error("missing source")),
    }
}

fn id_input(inputs: &[PortRuntimeValue], index: usize, name: &str) -> PluginResult<u64> {
    match inputs.get(index) {
        Some(PortRuntimeValue::Int(value)) if *value > 0 => Ok(*value as u64),
        _ => Err(step_part_error(format!("invalid {name}"))),
    }
}

fn node_step_part(
    inputs: &[PortRuntimeValue],
    ctx: &mut NodeEvalContext,
) -> PluginResult<Vec<PortRuntimeValue>> {
    let source = source_input(inputs)?;
    let part_id = id_input(inputs, 1, "part_id")?;

    // Extract everything needed while the pending-asset lock is held.
    let (part, mesh_data) = {
        let pending = PENDING
            .lock()
            .map_err(|_| PluginError::Internal("pending asset lock poisoned".into()))?;

        let session = pending.get(&source).ok_or_else(|| {
            step_part_error(format!(
                "source {source} is not open; reload the scene or import the file again"
            ))
        })?;

        let part = session
            .meta
            .parts
            .iter()
            .find(|part| part.id == part_id)
            .cloned()
            .ok_or_else(|| step_part_error(format!("part {part_id} not found in import")))?;

        let mesh_data = session
            .meshes
            .get(&part_id)
            .cloned()
            .ok_or_else(|| step_part_error(format!("part {part_id} has no geometry")))?;

        (part, mesh_data)
    };

    // The lock is released here. Mesh data is now independently owned.
    let mesh = ctx
        .mesh_allocator
        .alloc_mesh(mesh_data.positions, mesh_data.indices);

    // The allocator places new objects in this node's subgraph collection.
    let object = match ctx.scene_allocator.current_object() {
        Some(object) => object,
        None => ctx.scene_allocator.alloc_object(&part.name, None),
    };

    ctx.scene_allocator.set_object_mesh(object, mesh);

    let (translation, rotation, scale) = transform_to_scene(&part.world_transform);

    ctx.scene_allocator
        .set_object_transform(object, translation, rotation, scale);

    ctx.scene_allocator
        .set_visible(EntityHandle::Object(object), part.visible);

    Ok(vec![PortRuntimeValue::Object(object)])
}
