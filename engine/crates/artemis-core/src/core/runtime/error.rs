use thiserror::Error;

#[derive(Debug, Error)]
pub enum GraphError {
    #[error("Invalid graph JSON: {0}")]
    InvalidJson(#[from] serde_json::Error),
}
