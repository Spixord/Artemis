use crate::{NodeId, ObjectHandle, PortRef};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[non_exhaustive]
pub enum PluginEvent {
    Registered,
    Activated,
    Deactivated,
    NodeRegistered {
        key: String,
    },
    ImportStarted {
        importer_id: String,
    },
    ImportFinished {
        importer_id: String,
    },
    ExportStarted {
        exporter_id: String,
    },
    ExportFinished {
        exporter_id: String,
    },
    SceneChanged,
    GraphChanged,
    Progress {
        value: f32,
        message: Option<String>,
    },
    Warning {
        message: String,
    },
    Error {
        message: String,
    },
    Custom {
        kind: String,
        payload: serde_json::Value,
    },
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[non_exhaustive]
pub enum ExecutionEvent {
    NodeExecuted { node: NodeId },
    NodeFailed { node: NodeId, message: String },
    ObjectSelected { object: ObjectHandle },
    ConnectionCreated { from: PortRef, to: PortRef },
}
