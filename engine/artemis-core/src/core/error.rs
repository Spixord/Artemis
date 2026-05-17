use artemis_plugin_api::PluginError;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum ArtemisError {
    #[error("opcode {0} not found in registry")]
    UnknownOpcode(u32),

    #[error("node type collision: opcode {0} registered by both {1} and {2}")]
    OpcodeCollision(u32, &'static str, &'static str),

    #[error("plugin '{id}' registration failed: {source}")]
    PluginRegistration {
        id: &'static str,
        source: PluginError,
    },

    #[error("plugin command failed in '{plugin}': {source}")]
    PluginCommand {
        plugin: &'static str,
        source: PluginError,
    },

    #[error("node eval error (opcode={opcode}, plugin={plugin}): {source}")]
    NodeEval {
        opcode: u32,
        plugin: &'static str,
        source: PluginError,
    },

    #[error("invalid mesh handle: {0:?}")]
    InvalidHandle(artemis_plugin_api::MeshHandle),

    #[error("serialization error: {0}")]
    Serialize(String),

    #[error("invalid command payload")]
    BadPayload,
}

#[derive(serde::Serialize)]
pub struct WasmError {
    pub code: &'static str,
    pub message: String,
    pub plugin: Option<&'static str>,
}

impl From<&ArtemisError> for WasmError {
    fn from(e: &ArtemisError) -> Self {
        match e {
            ArtemisError::PluginRegistration { id, .. } => WasmError {
                code: "PLUGIN_REGISTRATION",
                message: e.to_string(),
                plugin: Some(id),
            },
            ArtemisError::NodeEval { plugin, .. } => WasmError {
                code: "NODE_EVAL",
                message: e.to_string(),
                plugin: Some(plugin),
            },
            _ => WasmError {
                code: "CORE_ERROR",
                message: e.to_string(),
                plugin: None,
            },
        }
    }
}
