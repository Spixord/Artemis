use serde::{Deserialize, Serialize};
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
unsafe extern "C" {
    #[wasm_bindgen(js_namespace = globalThis, js_name = occt_import_step_preview_json)]
    fn occt_import_step_preview_json(vfs_path: &str, quality: f32) -> String;
}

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

#[derive(Debug, Clone, Deserialize)]
pub struct ImportedMesh {
    pub positions: Vec<[f32; 3]>,
    pub indices: Vec<u32>,
    pub meta: ImportMeta,
}

pub fn import_step_preview(vfs_path: &str, quality: f32) -> Result<ImportedMesh, String> {
    let json = occt_import_step_preview_json(vfs_path, quality);
    serde_json::from_str(&json).map_err(|e| format!("invalid OCCT JSON: {e}"))
}
