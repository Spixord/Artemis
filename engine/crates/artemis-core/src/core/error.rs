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

    #[error("node eval error (opcode={opcode}, plugin={plugin}): {source}")]
    NodeEval {
        opcode: u32,
        plugin: &'static str,
        source: PluginError,
    },
}
