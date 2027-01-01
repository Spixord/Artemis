use thiserror::Error;

#[derive(Debug, Error)]
pub enum CompilerError {
    #[error("Node {node_id} references unknown definition {definition_id}")]
    UnknownNode { node_id: u32, definition_id: u32 },

    #[error("Invalid graph JSON: {0}")]
    InvalidJson(#[from] serde_json::Error),
}
