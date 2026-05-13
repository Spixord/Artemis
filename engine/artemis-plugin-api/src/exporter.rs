use crate::{ExportContext, NodeId, ObjectHandle, PluginCapabilities, PortValue, Result};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ExporterSpec {
    pub id: String,
    pub label: String,
    pub extensions: Vec<String>,
    pub mime_types: Vec<String>,
    pub capabilities: PluginCapabilities,
    pub metadata: serde_json::Value,
}

impl ExporterSpec {
    pub fn new(id: impl Into<String>, label: impl Into<String>) -> Self {
        Self {
            id: id.into(),
            label: label.into(),
            extensions: Vec::new(),
            mime_types: Vec::new(),
            capabilities: PluginCapabilities::new(),
            metadata: serde_json::Value::Null,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ExportSelection {
    pub nodes: Vec<NodeId>,
    pub objects: Vec<ObjectHandle>,
    pub metadata: serde_json::Value,
}

impl ExportSelection {
    pub fn all() -> Self {
        Self {
            nodes: Vec::new(),
            objects: Vec::new(),
            metadata: serde_json::Value::Null,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ExportResult {
    pub bytes: Vec<u8>,
    pub mime_type: String,
    pub warnings: Vec<String>,
    pub metadata: serde_json::Value,
}

pub trait ExporterPlugin {
    fn spec(&self) -> &ExporterSpec;

    fn export(
        &self,
        ctx: &mut dyn ExportContext,
        selection: ExportSelection,
    ) -> Result<ExportResult>;
}
