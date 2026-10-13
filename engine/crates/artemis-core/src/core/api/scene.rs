use crate::state::EXECUTION_STATE;
use artemis_shared::handles::{MeshHandle, NodeHandle, ObjectHandle};

pub fn get_node_for_object(object_handle: u32) -> u32 {
    EXECUTION_STATE.with(|state| {
        state
            .borrow()
            .runtime()
            .borrow()
            .scene_entities()
            .node_for_object(ObjectHandle(object_handle))
            .map(|h| h.0)
            .unwrap_or(u32::MAX)
    })
}

pub fn get_object_for_node(node_id: u32) -> u32 {
    EXECUTION_STATE.with(|state| {
        state
            .borrow()
            .runtime()
            .borrow()
            .scene_entities()
            .object_for_node(NodeHandle(node_id))
            .map(|h| h.0)
            .unwrap_or(u32::MAX)
    })
}

pub fn set_display_node(node_id: u32) {
    EXECUTION_STATE.with(|state| {
        state
            .borrow()
            .runtime()
            .borrow_mut()
            .set_display_node(if node_id == u32::MAX {
                None
            } else {
                Some(NodeHandle(node_id))
            });
    });
}

pub fn get_display_node() -> u32 {
    EXECUTION_STATE.with(|state| {
        state
            .borrow()
            .runtime()
            .borrow()
            .display_node()
            .map(|h| h.0)
            .unwrap_or(u32::MAX)
    })
}

pub fn get_display_mesh_for_object(object_handle: ObjectHandle) -> Option<MeshHandle> {
    EXECUTION_STATE.with(|state| {
        state
            .borrow()
            .runtime()
            .borrow()
            .scene_entities()
            .display_mesh(object_handle)
    })
}

pub fn get_scene_outliner_snapshot() -> String {
    EXECUTION_STATE.with(|state| {
        let runtime = state.borrow().runtime();
        let nodes = runtime.borrow().scene_outliner_nodes();

        serde_json::to_string(&nodes).unwrap_or_else(|_| "[]".to_string())
    })
}

pub fn get_scene_outliner_revision() -> u64 {
    EXECUTION_STATE.with(|state| state.borrow().runtime().borrow().scene_revision())
}
