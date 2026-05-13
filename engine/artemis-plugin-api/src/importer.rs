use crate::{
    Capability, ImportContext, NodeId, ObjectHandle, PluginCapabilities, PluginError, PortValue,
    Result,
};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ImporterSpec {
    pub id: String,
    pub label: String,
    pub extensions: Vec<String>,
    pub mime_types: Vec<String>,
    pub capabilities: PluginCapabilities,
    pub batchable: bool,
    pub metadata: serde_json::Value,
}

impl ImporterSpec {
    pub fn new(id: impl Into<String>, label: impl Into<String>) -> Self {
        Self {
            id: id.into(),
            label: label.into(),
            extensions: Vec::new(),
            mime_types: Vec::new(),
            capabilities: PluginCapabilities::new(),
            batchable: false,
            metadata: serde_json::Value::Null,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ImportOptions {
    pub generate_uvs: bool,
    pub repair_mesh: bool,
    pub preserve_layers: bool,
    pub batch_mode: bool,
    pub metadata: serde_json::Value,
}

impl Default for ImportOptions {
    fn default() -> Self {
        Self {
            generate_uvs: false,
            repair_mesh: false,
            preserve_layers: true,
            batch_mode: false,
            metadata: serde_json::Value::Null,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ImportResult {
    pub created_nodes: Vec<NodeId>,
    pub created_objects: Vec<ObjectHandle>,
    pub warnings: Vec<String>,
    pub metadata: serde_json::Value,
}

impl ImportResult {
    pub fn empty() -> Self {
        Self {
            created_nodes: Vec::new(),
            created_objects: Vec::new(),
            warnings: Vec::new(),
            metadata: serde_json::Value::Null,
        }
    }
}

pub trait ImporterPlugin {
    fn spec(&self) -> &ImporterSpec;

    fn import(&self, ctx: &mut dyn ImportContext, input: &[u8]) -> Result<ImportResult>;
}
