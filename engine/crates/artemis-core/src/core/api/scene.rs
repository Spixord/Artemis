use crate::core::engine::ArtemisCore;
use artemis_shared::handles::{NodeHandle, ObjectHandle};

pub fn get_node_for_object(engine: &ArtemisCore, object_handle: u32) -> u32 {
    engine
        .execution()
        .runtime()
        .scene_entities()
        .node_for_object(ObjectHandle(object_handle))
        .map(|h| h.0)
        .unwrap_or(u32::MAX)
}
pub fn get_object_for_node(engine: &ArtemisCore, node_id: u32) -> u32 {
    engine
        .execution()
        .runtime()
        .scene_entities()
        .object_for_node(NodeHandle(node_id))
        .map(|h| h.0)
        .unwrap_or(u32::MAX)
}

pub fn set_display_node(engine: &mut ArtemisCore, node_id: u32) {
    engine
        .execution_mut()
        .runtime_mut()
        .set_display_node(if node_id == u32::MAX {
            None
        } else {
            Some(NodeHandle(node_id))
        });
}

pub fn get_display_node(engine: &ArtemisCore) -> u32 {
    engine
        .execution()
        .runtime()
        .display_node()
        .map(|h| h.0)
        .unwrap_or(u32::MAX)
}

pub fn get_scene_outliner_snapshot(engine: &ArtemisCore) -> String {
    let nodes = engine.execution().runtime().scene_outliner_nodes();

    serde_json::to_string(&nodes).unwrap_or_else(|_| "[]".to_string())
}

pub fn get_scene_outliner_revision(engine: &ArtemisCore) -> u64 {
    engine.execution().runtime().scene_revision()
}

pub fn export_scene_for_host(engine: &ArtemisCore) -> Vec<u8> {
    let execution = engine.execution();
    let (header, body) = execution
        .runtime()
        .scene_entities()
        .export_for_host(execution.resources().mesh_pool());
    let header = serde_json::to_vec(&header).unwrap_or_default();

    let mut out = Vec::with_capacity(4 + header.len() + body.len());
    out.extend_from_slice(&(header.len() as u32).to_le_bytes());
    out.extend_from_slice(&header);
    out.extend_from_slice(&body);
    out
}
