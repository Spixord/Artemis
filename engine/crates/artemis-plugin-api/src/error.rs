use thiserror::Error;

#[derive(Debug, Error)]
pub enum PluginError {
    #[error("parse error in {format}: {msg}")]
    ParseError { format: &'static str, msg: String },

    #[error("io error: {0}")]
    Io(#[from] std::io::Error),

    #[error("node eval error in {node_type}: {msg}")]
    NodeEval {
        node_type: &'static str,
        msg: String,
    },

    #[error("resource not found: {0}")]
    ResourceNotFound(String),

    #[error("unsupported operation: {0}")]
    Unsupported(String),

    #[error("internal plugin error: {0}")]
    Internal(String),
}

pub type PluginResult<T> = Result<T, PluginError>;
