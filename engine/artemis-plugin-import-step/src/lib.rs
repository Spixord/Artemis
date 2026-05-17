use artemis_plugin_api::*;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::{Arc, Mutex};

#[derive(Default)]
pub struct StepImportPlugin {
    plugin_id: u32,
    opcode_base: u32,
    /// Loaded-but-not-finalized STEP objects, keyed by OpaqueHandle.local_id
    pending: Arc<Mutex<HashMap<u64, PendingMesh>>>,
}

struct PendingMesh {
    vertices: Vec<[f32; 3]>,
    indices: Vec<u32>,
    /// Metadata from STEP (part name, units, bounding box)
    meta: StepMeta,
}

#[derive(Clone, Serialize, Deserialize, Debug)]
struct StepMeta {
    part_name: String,
    unit: String,
    vertex_count: usize,
    face_count: usize,
    bounding_box: [[f32; 3]; 2],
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
            description: "Imports STEP (ISO 10303) and STL files for CAD-to-mesh workflow.",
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
            // Node 0: Load STEP/STL → preview handle
            NodeDeclaration {
                name: "StepLoad",
                display_name: "Load CAD File",
                category: "Import",
                inputs: &[
                    PortDecl {
                        name: "file_path",
                        ty: PortType::String,
                        optional: false,
                        default_value: None,
                    },
                    PortDecl {
                        name: "tessellation_quality",
                        ty: PortType::Float,
                        optional: true,
                        default_value: Some(PortDefault::Float(0.5)),
                    },
                    PortDecl {
                        name: "target_density",
                        ty: PortType::String,
                        optional: true,
                        default_value: Some(PortDefault::String("medium")),
                    },
                ],
                outputs: &[
                    PortDecl {
                        name: "preview_handle",
                        ty: PortType::Handle(0),
                        optional: false,
                        default_value: None,
                    },
                    PortDecl {
                        name: "meta_json",
                        ty: PortType::String,
                        optional: false,
                        default_value: None,
                    },
                ],
                eval_fn: node_step_load,
            },
            // Node 1: Finalize preview → real MeshHandle in scene
            NodeDeclaration {
                name: "StepFinalize",
                display_name: "Finalize CAD Import",
                category: "Import",
                inputs: &[
                    PortDecl {
                        name: "preview_handle",
                        ty: PortType::Handle(0),
                        optional: false,
                        default_value: None,
                    },
                    PortDecl {
                        name: "apply_repair",
                        ty: PortType::Bool,
                        optional: true,
                        default_value: Some(PortDefault::Bool(true)),
                    },
                ],
                outputs: &[PortDecl {
                    name: "mesh",
                    ty: PortType::Mesh,
                    optional: false,
                    default_value: None,
                }],
                eval_fn: node_step_finalize,
            },
        ]
    }

    /// Commands called from Angular UI before node eval
    /// e.g. "preview_file" → loads file, returns metadata JSON for UI to show
    fn handle_command(&mut self, command: &str, payload: &[u8]) -> PluginResult<Vec<u8>> {
        match command {
            "preview_file" => {
                #[derive(serde::Deserialize)]
                struct Req {
                    file_path: String,
                    quality: f32,
                }
                let req: Req = serde_json::from_slice(payload)
                    .map_err(|e| PluginError::Internal(e.to_string()))?;

                let (vertices, indices, meta) = load_step_file(&req.file_path, req.quality)?;
                let local_id = {
                    let mut map = self.pending.lock().unwrap();
                    let id = map.len() as u64;
                    map.insert(
                        id,
                        PendingMesh {
                            vertices,
                            indices,
                            meta: meta.clone(),
                        },
                    );
                    id
                };
                let resp = serde_json::json!({
                    "local_id": local_id,
                    "plugin_id": self.plugin_id,
                    "meta": meta,
                });
                Ok(serde_json::to_vec(&resp).unwrap())
            }
            "discard_preview" => {
                #[derive(serde::Deserialize)]
                struct Req {
                    local_id: u64,
                }
                let req: Req = serde_json::from_slice(payload)
                    .map_err(|e| PluginError::Internal(e.to_string()))?;
                self.pending.lock().unwrap().remove(&req.local_id);
                Ok(b"ok".to_vec())
            }
            _ => Err(PluginError::Unsupported(command.to_string())),
        }
    }
}

// ── Node eval functions ──────────────────────────────────────────────────────

fn node_step_load(inputs: &[PortValue], ctx: &mut NodeEvalContext) -> PluginResult<Vec<PortValue>> {
    let file_path = match inputs.get(0) {
        Some(PortValue::String(s)) => s.clone(),
        _ => {
            return Err(PluginError::NodeEval {
                node_type: "StepLoad",
                msg: "missing file_path".into(),
            });
        }
    };
    let quality = match inputs.get(1) {
        Some(PortValue::Float(f)) => *f as f32,
        _ => 0.5,
    };

    let (vertices, indices, meta) = load_step_file(&file_path, quality)?;

    // Store pending mesh in node state so finalize node can access it
    let pending_key = format!("pending_{}", file_path);
    let data = serde_json::to_vec(&(&vertices, &indices)).unwrap();
    ctx.node_state.set(&pending_key, data);

    let handle = ctx.next_opaque_handle();
    let meta_json = serde_json::to_string(&meta).unwrap();

    Ok(vec![
        PortValue::Handle(handle),
        PortValue::String(meta_json),
    ])
}

fn node_step_finalize(
    inputs: &[PortValue],
    ctx: &mut NodeEvalContext,
) -> PluginResult<Vec<PortValue>> {
    let handle = match inputs.get(0) {
        Some(PortValue::Handle(h)) => *h,
        _ => {
            return Err(PluginError::NodeEval {
                node_type: "StepFinalize",
                msg: "missing handle".into(),
            });
        }
    };
    let apply_repair = match inputs.get(1) {
        Some(PortValue::Bool(b)) => *b,
        _ => true,
    };

    // Retrieve stored mesh from node state (keyed by handle local_id)
    let state_key = format!("mesh_{}", handle.local_id);
    let data = ctx
        .node_state
        .get(&state_key)
        .ok_or_else(|| PluginError::ResourceNotFound(state_key))?;
    let (mut vertices, mut indices): (Vec<[f32; 3]>, Vec<u32>) =
        serde_json::from_slice(&data).map_err(|e| PluginError::Internal(e.to_string()))?;

    if apply_repair {
        repair_mesh(&mut vertices, &mut indices);
    }

    let mesh_handle = ctx.mesh_allocator.alloc_mesh(vertices, indices);
    Ok(vec![PortValue::Mesh(mesh_handle)])
}

// ── Actual parsing logic ─────────────────────────────────────────────────────

fn load_step_file(path: &str, quality: f32) -> PluginResult<(Vec<[f32; 3]>, Vec<u32>, StepMeta)> {
    // Detect format
    let ext = path.rsplit('.').next().unwrap_or("").to_lowercase();
    match ext.as_str() {
        "stp" | "step" => parse_step(path, quality),
        "stl" => parse_stl(path),
        other => Err(PluginError::Unsupported(format!("format: .{}", other))),
    }
}

fn parse_step(path: &str, quality: f32) -> PluginResult<(Vec<[f32; 3]>, Vec<u32>, StepMeta)> {
    // truck-stepio parses STEP; truck-modeling tessellates the B-rep solids
    // quality (0.0-1.0) controls tessellation tolerance
    // ... (truck API calls here)
    todo!("truck-stepio integration")
}

fn parse_stl(path: &str) -> PluginResult<(Vec<[f32; 3]>, Vec<u32>, StepMeta)> {
    // STL is trivial: binary or ASCII, read triangles directly
    todo!("stl reader")
}

fn repair_mesh(vertices: &mut Vec<[f32; 3]>, indices: &mut Vec<u32>) {
    // meshopt: weld vertices, fix winding, remove degenerate triangles
    // meshopt::optimize_vertex_cache(indices, indices.len(), vertices.len());
    // meshopt::weld_meshlet_vertices(...)
    todo!("meshopt repair")
}
