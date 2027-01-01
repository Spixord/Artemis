use serde::{Deserialize, Serialize};
use std::collections::HashMap;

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
pub struct ImportedMesh {
    pub positions: Vec<[f32; 3]>,
    pub indices: Vec<u32>,
}

#[derive(Deserialize)]
struct MeshSlice {
    part_id: u64,
    pos_offset: usize,
    pos_len: usize,
    idx_offset: usize,
    idx_len: usize,
}

#[derive(Deserialize)]
struct EnvelopeHeader {
    source_id: String,
    meta: ImportMeta,
    meshes: Vec<MeshSlice>,
}

pub fn decode_envelope(
    payload: &[u8],
) -> Result<(String, ImportMeta, HashMap<u64, ImportedMesh>), String> {
    let len_bytes = payload.get(0..4).ok_or("envelope too short")?;
    let header_len = u32::from_le_bytes(len_bytes.try_into().unwrap()) as usize;

    let header_bytes = payload
        .get(4..4 + header_len)
        .ok_or("envelope header out of range")?;
    let header: EnvelopeHeader = serde_json::from_slice(header_bytes)
        .map_err(|e| format!("invalid envelope header: {e}"))?;

    let body = payload
        .get(((4 + header_len + 3) & !3)..)
        .ok_or("envelope body out of range")?;

    let slice = |offset: usize, len: usize| {
        body.get(offset..offset.checked_add(len).ok_or("slice overflow")?)
            .ok_or_else(|| "mesh slice out of range".to_string())
    };

    let mut meshes = HashMap::with_capacity(header.meshes.len());

    for s in &header.meshes {
        let positions = decode_positions(slice(s.pos_offset, s.pos_len)?)?;
        let indices = decode_indices(slice(s.idx_offset, s.idx_len)?)?;
        meshes.insert(s.part_id, ImportedMesh { positions, indices });
    }

    Ok((header.source_id, header.meta, meshes))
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

#[derive(Deserialize)]
struct StlRequestHeader {
    source_id: String,
    file_name: String,
}

/// request = [u32 LE headerLen][header JSON { source_id, file_name }][raw STL bytes]
pub fn decode_stl_request(payload: &[u8]) -> Result<(String, String, &[u8]), String> {
    let len_bytes = payload.get(0..4).ok_or("request too short")?;
    let header_len = u32::from_le_bytes(len_bytes.try_into().unwrap()) as usize;
    let header_end = 4usize
        .checked_add(header_len)
        .ok_or("request header overflow")?;

    let header_bytes = payload
        .get(4..header_end)
        .ok_or("request header out of range")?;
    let header: StlRequestHeader =
        serde_json::from_slice(header_bytes).map_err(|e| format!("invalid request header: {e}"))?;

    Ok((header.source_id, header.file_name, &payload[header_end..]))
}
