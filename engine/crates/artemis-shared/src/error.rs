use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

/// Stable public Artemis error classification.
///
/// These codes are part of the external compatibility contract.
/// Never reuse a retired code for another meaning.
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

    #[serde(rename = "ART-GRAPH-001")]
    GraphParseFailed,

    #[serde(rename = "ART-GRAPH-002")]
    GraphCompileFailed,

    #[serde(rename = "ART-GRAPH-003")]
    GraphInvalidConnection,

    #[serde(rename = "ART-EXEC-001")]
    ExecutionFailed,

    #[serde(rename = "ART-EXEC-002")]
    ExecutionInvariantViolation,

    #[serde(rename = "ART-GPU-001")]
    RenderStateUnavailable,

    #[serde(rename = "ART-GPU-002")]
    GpuOperationFailed,

    #[serde(rename = "ART-GPU-003")]
    GpuResourceInvalid,

    #[serde(rename = "ART-RES-001")]
    ResourceNotFound,

    #[serde(rename = "ART-RES-002")]
    InvalidResourceHandle,

    #[serde(rename = "ART-SCENE-001")]
    SceneEntityNotFound,

    #[serde(rename = "ART-SCENE-002")]
    SceneInvalidParent,

    #[serde(rename = "ART-SCENE-003")]
    SceneHierarchyCycle,

    #[serde(rename = "ART-SCENE-004")]
    SceneInvalidMeshAttachment,

    #[serde(rename = "ART-RENDER-001")]
    RenderOperationFailed,

    #[serde(rename = "ART-RENDER-002")]
    RenderPipelineFailed,

    #[serde(rename = "ART-MAT-001")]
    MaterialOperationFailed,

    #[serde(rename = "ART-MAT-002")]
    MaterialShaderFailed,

    #[serde(rename = "ART-WASM-001")]
    InvalidWasmArgument,

    #[serde(rename = "ART-WASM-002")]
    WasmApiUnavailable,

    #[serde(rename = "ART-INTERNAL-001")]
    InternalError,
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

            Self::GraphParseFailed => "ART-GRAPH-001",

            Self::GraphCompileFailed => "ART-GRAPH-002",

            Self::GraphInvalidConnection => "ART-GRAPH-003",

            Self::ExecutionFailed => "ART-EXEC-001",

            Self::ExecutionInvariantViolation => "ART-EXEC-002",

            Self::RenderStateUnavailable => "ART-GPU-001",

            Self::GpuOperationFailed => "ART-GPU-002",

            Self::GpuResourceInvalid => "ART-GPU-003",

            Self::ResourceNotFound => "ART-RES-001",

            Self::InvalidResourceHandle => "ART-RES-002",

            Self::SceneEntityNotFound => "ART-SCENE-001",

            Self::SceneInvalidParent => "ART-SCENE-002",

            Self::SceneHierarchyCycle => "ART-SCENE-003",

            Self::SceneInvalidMeshAttachment => "ART-SCENE-004",

            Self::RenderOperationFailed => "ART-RENDER-001",

            Self::RenderPipelineFailed => "ART-RENDER-002",

            Self::MaterialOperationFailed => "ART-MAT-001",

            Self::MaterialShaderFailed => "ART-MAT-002",

            Self::InvalidWasmArgument => "ART-WASM-001",

            Self::WasmApiUnavailable => "ART-WASM-002",

            Self::InternalError => "ART-INTERNAL-001",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ErrorSeverity {
    Warning,
    Error,
    Fatal,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct ErrorContext {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub subsystem: Option<String>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub operation: Option<String>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub plugin_id: Option<String>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub node_id: Option<u32>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub opcode: Option<u32>,

    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub details: BTreeMap<String, String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ArtemisErrorReport {
    pub code: ArtemisErrorCode,

    pub severity: ErrorSeverity,

    pub message: String,

    pub retryable: bool,

    #[serde(default)]
    pub context: ErrorContext,
}
