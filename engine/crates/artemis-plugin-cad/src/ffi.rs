use js_sys::Uint8Array;
use serde::{Deserialize, Serialize};
use wasm_bindgen::prelude::*;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CadPartMeta {
    pub id: u64,
    pub parent_id: u64,
    pub name: String,
    pub is_assembly: bool,
    pub is_component: bool,
    pub has_geometry: bool,
    pub visible: bool,

    /// Placement relative to the original XDE parent.
    pub transform: Vec<f64>,

    /// Accumulated placement from the STEP root.
    pub world_transform: Vec<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ImportMeta {
    pub asset_id: u64,
    pub file_name: String,
    pub format: String,
    pub unit: String,

    pub root_count: usize,
    pub part_count: usize,

    pub vertex_count: usize,
    pub face_count: usize,

    pub bounding_box: [[f32; 3]; 2],

    #[serde(default)]
    pub parts: Vec<CadPartMeta>,
}

#[derive(Debug, Clone)]
pub struct StepAsset {
    pub asset_id: u64,
    pub meta: ImportMeta,
}

#[derive(Debug, Clone)]
pub struct ImportedMesh {
    pub positions: Vec<[f32; 3]>,
    pub indices: Vec<u32>,
}

#[derive(Debug, Clone)]
pub struct ImportedPart {
    pub meta: CadPartMeta,
    pub mesh: Option<ImportedMesh>,
}

#[derive(Debug, Clone)]
pub struct ImportedAsset {
    pub meta: ImportMeta,
    pub parts: Vec<ImportedPart>,
}

#[derive(Debug, Clone, Deserialize)]
struct AssetStructureResponse {
    pub ok: bool,

    #[serde(default)]
    pub asset_id: u64,

    #[serde(default)]
    pub format: String,

    #[serde(default)]
    pub unit: String,

    #[serde(default)]
    pub root_count: usize,

    #[serde(default)]
    pub part_count: usize,

    #[serde(default)]
    pub bounding_box: [[f64; 3]; 2],

    #[serde(default)]
    pub parts: Vec<CadPartMeta>,

    #[serde(default)]
    pub error: Option<String>,
}

#[wasm_bindgen]
extern "C" {
    #[wasm_bindgen(js_name = occt_asset_load_step)]
    fn js_occt_asset_load_step(vfs_path: &str) -> u64;

    #[wasm_bindgen(js_name = occt_asset_get_structure_json)]
    fn js_occt_asset_get_structure_json(asset_id: u64) -> String;

    #[wasm_bindgen(js_name = occt_asset_tessellate_part)]
    fn js_occt_asset_tessellate_part(
        asset_id: u64,
        part_id: u64,
        linear_deflection: f64,
        angular_deflection: f64,
        relative_deflection: bool,
        parallel: bool,
    ) -> u64;

    #[wasm_bindgen(js_name = occt_asset_free)]
    fn js_occt_asset_free(asset_id: u64);

    #[wasm_bindgen(js_name = occt_mesh_free)]
    fn js_occt_mesh_free(mesh_id: u64);

    #[wasm_bindgen(js_name = occt_mesh_positions_bytes)]
    fn js_occt_mesh_positions_bytes(mesh_id: u64) -> Uint8Array;

    #[wasm_bindgen(js_name = occt_mesh_indices_bytes)]
    fn js_occt_mesh_indices_bytes(mesh_id: u64) -> Uint8Array;

    #[wasm_bindgen(js_name = occt_mesh_vertex_count)]
    fn js_occt_mesh_vertex_count(mesh_id: u64) -> u64;

    #[wasm_bindgen(js_name = occt_mesh_face_count)]
    fn js_occt_mesh_face_count(mesh_id: u64) -> u64;
}

fn u64_count_to_usize(value: u64, name: &str) -> Result<usize, String> {
    usize::try_from(value).map_err(|_| format!("{name} is too large for this platform"))
}

pub fn load_step_asset(vfs_path: &str) -> Result<StepAsset, String> {
    if vfs_path.trim().is_empty() {
        return Err("missing STEP VFS path".to_string());
    }

    let asset_id = js_occt_asset_load_step(vfs_path);

    if asset_id == 0 {
        return Err("OCCT STEP load returned null asset handle".to_string());
    }

    let structure_json = match get_structure_json(asset_id) {
        Ok(json) => json,
        Err(error) => {
            js_occt_asset_free(asset_id);
            return Err(error);
        }
    };

    let response: AssetStructureResponse = match serde_json::from_str(&structure_json) {
        Ok(value) => value,
        Err(error) => {
            js_occt_asset_free(asset_id);

            return Err(format!("invalid OCCT structure JSON: {error}"));
        }
    };

    if !response.ok {
        js_occt_asset_free(asset_id);

        return Err(response
            .error
            .unwrap_or_else(|| "OCCT STEP load failed".to_string()));
    }

    let bounding_box = [
        [
            response.bounding_box[0][0] as f32,
            response.bounding_box[0][1] as f32,
            response.bounding_box[0][2] as f32,
        ],
        [
            response.bounding_box[1][0] as f32,
            response.bounding_box[1][1] as f32,
            response.bounding_box[1][2] as f32,
        ],
    ];

    let file_name = vfs_path
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or(vfs_path)
        .to_string();

    let meta = ImportMeta {
        asset_id,

        file_name,

        format: if response.format.is_empty() {
            "STEP".to_string()
        } else {
            response.format
        },

        unit: if response.unit.is_empty() {
            "mm".to_string()
        } else {
            response.unit
        },

        root_count: response.root_count,

        part_count: response.part_count,

        vertex_count: 0,

        face_count: 0,

        bounding_box,

        parts: response.parts,
    };

    Ok(StepAsset { asset_id, meta })
}

fn get_structure_json(asset_id: u64) -> Result<String, String> {
    let json = js_occt_asset_get_structure_json(asset_id);

    if json.is_empty() {
        return Err("OCCT returned empty structure JSON".to_string());
    }

    Ok(json)
}

// ============================================================
// Tessellation
// ============================================================

pub fn tessellate_step_part(
    asset: &StepAsset,
    part_id: u64,
    linear_deflection: f64,
    angular_deflection: f64,
    relative_deflection: bool,
    parallel: bool,
) -> Result<u64, String> {
    let mesh_id = js_occt_asset_tessellate_part(
        asset.asset_id,
        part_id,
        linear_deflection.max(1e-6),
        angular_deflection.max(1e-6),
        relative_deflection,
        parallel,
    );

    if mesh_id == 0 {
        return Err(format!(
            "OCCT tessellation returned null mesh for part {}",
            part_id
        ));
    }

    Ok(mesh_id)
}

// ============================================================
// Mesh extraction
//
// Geometry is transferred as binary Uint8Array data, never
// JSON.
// ============================================================

pub fn read_mesh(mesh_id: u64) -> Result<ImportedMesh, String> {
    if mesh_id == 0 {
        return Err("invalid mesh handle".to_string());
    }

    let position_bytes = js_occt_mesh_positions_bytes(mesh_id);

    let index_bytes = js_occt_mesh_indices_bytes(mesh_id);

    let expected_vertex_count =
        u64_count_to_usize(js_occt_mesh_vertex_count(mesh_id), "occt_mesh_vertex_count")?;

    let expected_face_count =
        u64_count_to_usize(js_occt_mesh_face_count(mesh_id), "occt_mesh_face_count")?;

    let positions = decode_positions(&position_bytes.to_vec())?;

    let indices = decode_indices(&index_bytes.to_vec())?;

    if positions.len() != expected_vertex_count {
        return Err(format!(
            "OCCT vertex count mismatch: metadata={}, buffer={}",
            expected_vertex_count,
            positions.len()
        ));
    }

    let actual_face_count = indices.len() / 3;

    if actual_face_count != expected_face_count {
        return Err(format!(
            "OCCT face count mismatch: metadata={}, buffer={}",
            expected_face_count, actual_face_count
        ));
    }

    Ok(ImportedMesh { positions, indices })
}

fn decode_positions(bytes: &[u8]) -> Result<Vec<[f32; 3]>, String> {
    if bytes.len() % 12 != 0 {
        return Err("position buffer size is not divisible by 12".to_string());
    }

    let mut result = Vec::with_capacity(bytes.len() / 12);

    for chunk in bytes.chunks_exact(12) {
        let x = f32::from_le_bytes(chunk[0..4].try_into().map_err(|_| "invalid position x")?);

        let y = f32::from_le_bytes(chunk[4..8].try_into().map_err(|_| "invalid position y")?);

        let z = f32::from_le_bytes(chunk[8..12].try_into().map_err(|_| "invalid position z")?);

        result.push([x, y, z]);
    }

    Ok(result)
}

fn decode_indices(bytes: &[u8]) -> Result<Vec<u32>, String> {
    if bytes.len() % 4 != 0 {
        return Err("index buffer size is not divisible by 4".to_string());
    }

    let mut result = Vec::with_capacity(bytes.len() / 4);

    for chunk in bytes.chunks_exact(4) {
        result.push(u32::from_le_bytes(
            chunk.try_into().map_err(|_| "invalid index")?,
        ));
    }

    Ok(result)
}

// ============================================================
// Convenience API used by StepLoad
// ============================================================

pub fn import_step_asset(vfs_path: &str, linear_deflection: f64) -> Result<ImportedAsset, String> {
    let asset = load_step_asset(vfs_path)?;

    let result = (|| {
        let mut parts = Vec::with_capacity(asset.meta.parts.len());

        let mut total_vertices = 0usize;
        let mut total_faces = 0usize;

        for part_meta in asset.meta.parts.iter().cloned() {
            if !part_meta.has_geometry {
                parts.push(ImportedPart {
                    meta: part_meta,
                    mesh: None,
                });

                continue;
            }

            let mesh_id =
                tessellate_step_part(&asset, part_meta.id, linear_deflection, 0.5, false, false)?;

            let mesh = match read_mesh(mesh_id) {
                Ok(mesh) => mesh,

                Err(error) => {
                    free_mesh(mesh_id);
                    return Err(error);
                }
            };

            free_mesh(mesh_id);

            total_vertices += mesh.positions.len();

            total_faces += mesh.indices.len() / 3;

            parts.push(ImportedPart {
                meta: part_meta,
                mesh: Some(mesh),
            });
        }

        let mut meta = asset.meta.clone();

        meta.vertex_count = total_vertices;

        meta.face_count = total_faces;

        Ok(ImportedAsset { meta, parts })
    })();

    free_asset(asset.asset_id);

    result
}

// ============================================================
// Explicit lifecycle helpers
// ============================================================

pub fn free_asset(asset_id: u64) {
    if asset_id != 0 {
        js_occt_asset_free(asset_id);
    }
}

pub fn free_mesh(mesh_id: u64) {
    if mesh_id != 0 {
        js_occt_mesh_free(mesh_id);
    }
}
