use crate::PluginId;
use crate::{ApiVersion, VersionRange};
use thiserror::Error;

pub type Result<T> = std::result::Result<T, PluginError>;

#[derive(Debug, Error)]
#[non_exhaustive]
pub enum PluginError {
    #[error("plugin `{plugin}` requires incompatible API version `{required}`")]
    UnsupportedApiVersion {
        plugin: PluginId,
        required: VersionRange,
        actual: ApiVersion,
    },

    #[error("invalid manifest: {0}")]
    InvalidManifest(String),

    #[error("duplicate registration: {0}")]
    DuplicateRegistration(String),

    #[error("permission denied: {0}")]
    PermissionDenied(String),

    #[error("not found: {0}")]
    NotFound(String),

    #[error("invalid input: {0}")]
    InvalidInput(String),

    #[error("runtime error: {0}")]
    Runtime(String),

    #[error("serialization error: {0}")]
    Serialization(String),

    #[error("io error: {0}")]
    Io(String),

    #[error("unsupported feature: {0}")]
    Unsupported(String),

    #[error("{0}")]
    Other(String),
}

impl From<serde_json::Error> for PluginError {
    fn from(value: serde_json::Error) -> Self {
        Self::Serialization(value.to_string())
    }
}

impl From<std::io::Error> for PluginError {
    fn from(value: std::io::Error) -> Self {
        Self::Io(value.to_string())
    }
}
