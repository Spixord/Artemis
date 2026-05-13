use crate::{NodeSpecId, PortSpec};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[non_exhaustive]
pub enum NodeKind {
    Pure,
    Stateful,
    Importer,
    Exporter,
    Tool,
    External,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct NodeUiHints {
    pub palette_visible: bool,
    pub collapsed_by_default: bool,
    pub preferred_width: Option<u32>,
}

impl Default for NodeUiHints {
    fn default() -> Self {
        Self {
            palette_visible: true,
            collapsed_by_default: false,
            preferred_width: None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct NodeSpec {
    pub id: NodeSpecId,
    pub key: String,
    pub label: String,
    pub category: String,
    pub kind: NodeKind,
    pub description: Option<String>,
    pub runtime_key: Option<String>,
    pub tags: Vec<String>,
    pub inputs: Vec<PortSpec>,
    pub outputs: Vec<PortSpec>,
    pub ui: NodeUiHints,
    pub metadata: serde_json::Value,
}

impl NodeSpec {
    pub fn new(
        id: NodeSpecId,
        key: impl Into<String>,
        label: impl Into<String>,
        category: impl Into<String>,
        kind: NodeKind,
    ) -> Self {
        Self {
            id,
            key: key.into(),
            label: label.into(),
            category: category.into(),
            kind,
            description: None,
            runtime_key: None,
            tags: Vec::new(),
            inputs: Vec::new(),
            outputs: Vec::new(),
            ui: NodeUiHints::default(),
            metadata: serde_json::Value::Null,
        }
    }
}
