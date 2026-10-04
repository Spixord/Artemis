use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ErrorSeverity {
    Warning,
    Error,
    Fatal,
}

/// Stable, public Artemis error identifiers.
///
/// IMPORTANT:
/// - Codes are part of the public compatibility contract.
/// - Never reuse a retired code.
/// - Never change the meaning of an existing code.
/// - Numeric suffixes have no semantic meaning.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum ArtemisErrorCode {
    #[serde(rename = "ART-INIT-001")]
    PluginRegistryInitializationFailed,

    #[serde(rename = "ART-INIT-002")]
    GpuInitializationFailed,

    #[serde(rename = "ART-REG-001")]
    UnknownOpcode,

    #[serde(rename = "ART-REG-002")]
    OpcodeCollision,

    #[serde(rename = "ART-PLG-001")]
    PluginRegistrationFailed,

    #[serde(rename = "ART-PLG-002")]
    PluginEvaluationFailed,

    #[serde(rename = "ART-PLG-003")]
    PluginInvalidOutput,

    #[serde(rename = "ART-EXEC-001")]
    ExecutionFailed,

    #[serde(rename = "ART-GPU-001")]
    GpuContextUnavailable,

    #[serde(rename = "ART-GPU-002")]
    GpuOperationFailed,

    #[serde(rename = "ART-GRAPH-001")]
    GraphParseFailed,

    #[serde(rename = "ART-SCENE-001")]
    SceneEntityNotFound,

    #[serde(rename = "ART-SCENE-002")]
    SceneInvalidParent,

    #[serde(rename = "ART-SCENE-003")]
    SceneHierarchyCycle,

    #[serde(rename = "ART-WASM-001")]
    InvalidWasmArgument,

    #[serde(rename = "ART-WASM-002")]
    WasmApiUnavailable,
}

impl ArtemisErrorCode {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::PluginRegistryInitializationFailed => "ART-INIT-001",
            Self::GpuInitializationFailed => "ART-INIT-002",

            Self::UnknownOpcode => "ART-REG-001",
            Self::OpcodeCollision => "ART-REG-002",

            Self::PluginRegistrationFailed => "ART-PLG-001",
            Self::PluginEvaluationFailed => "ART-PLG-002",
            Self::PluginInvalidOutput => "ART-PLG-003",

            Self::ExecutionFailed => "ART-EXEC-001",

            Self::GpuContextUnavailable => "ART-GPU-001",
            Self::GpuOperationFailed => "ART-GPU-002",

            Self::GraphParseFailed => "ART-GRAPH-001",

            Self::SceneEntityNotFound => "ART-SCENE-001",
            Self::SceneInvalidParent => "ART-SCENE-002",
            Self::SceneHierarchyCycle => "ART-SCENE-003",

            Self::InvalidWasmArgument => "ART-WASM-001",
            Self::WasmApiUnavailable => "ART-WASM-002",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct ErrorContext {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub operation: Option<String>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub plugin_id: Option<String>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub node_id: Option<u32>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub opcode: Option<u32>,

    /// Safe, structured diagnostic attributes.
    ///
    /// Never put secrets, file contents, stack traces, or large payloads here.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub details: BTreeMap<String, String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ArtemisErrorReport {
    pub code: ArtemisErrorCode,

    pub severity: ErrorSeverity,

    /// Safe human-readable description.
    ///
    /// Frontend must not parse this value to determine behavior.
    pub message: String,

    pub retryable: bool,

    #[serde(default)]
    pub context: ErrorContext,
}
