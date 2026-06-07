use serde::{Deserialize, Serialize};
use wasm_bindgen::prelude::*;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ImportMeta {
    pub file_name: String,
    pub format: String,
    pub unit: String,
    pub vertex_count: usize,
    pub face_count: usize,
    pub bounding_box: [[f32; 3]; 2],
    pub warnings: Vec<String>,
}

#[derive(Debug, Clone)]
pub struct ImportedMesh {
    pub positions: Vec<[f32; 3]>,
    pub indices: Vec<u32>,
    pub meta: ImportMeta,
}

#[derive(Debug, Clone, Deserialize)]
struct ImportEnvelope {
    ok: bool,
    #[serde(default)]
    positions: Vec<f32>,
    #[serde(default)]
    indices: Vec<u32>,
    #[serde(default)]
    meta: Option<ImportMeta>,
    #[serde(default)]
    error: Option<String>,
}

#[wasm_bindgen]
extern "C" {
    #[wasm_bindgen(js_name = occt_import_step_preview)]
    fn occt_import_step_preview(vfs_path: &str, quality: f32) -> JsValue;
}

pub fn import_step_preview(vfs_path: &str, quality: f32) -> Result<ImportedMesh, String> {
    let js = occt_import_step_preview(vfs_path, quality);
    let json = js
        .as_string()
        .ok_or_else(|| "bridge did not return a string".to_string())?;

    let env: ImportEnvelope =
        serde_json::from_str(&json).map_err(|e| format!("bad OCCT JSON: {e}"))?;

    if !env.ok {
        return Err(env
            .error
            .unwrap_or_else(|| "OCCT import failed".to_string()));
    }

    let meta = env.meta.ok_or_else(|| "missing meta".to_string())?;

    if env.positions.len() % 3 != 0 {
        return Err("positions length is not divisible by 3".to_string());
    }

    let mut positions_vec = Vec::with_capacity(env.positions.len() / 3);
    for chunk in env.positions.chunks_exact(3) {
        positions_vec.push([chunk[0], chunk[1], chunk[2]]);
    }

    Ok(ImportedMesh {
        positions: positions_vec,
        indices: env.indices,
        meta,
    })
}
