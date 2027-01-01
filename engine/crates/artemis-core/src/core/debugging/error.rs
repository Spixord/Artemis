use crate::core::util::js::js_error_message;
use thiserror::Error;
use wasm_bindgen::JsValue;

#[derive(Debug, Error)]
pub enum DebugError {
    #[error("Debug resource missing: {0} not found")]
    NotFound(String),

    #[error("Debug render pipeline creation failed: {0}")]
    PipelineCreation(String),

    #[error("Debug buffer creation failed: {0}")]
    BufferCreation(String),

    #[error("Debug texture error: {0}")]
    TextureError(String),

    #[error("Debug metadata serialization failed: {0}")]
    MetadataSerialization(String),

    #[error("Debug GPU operation failed: {0}")]
    GpuOperation(String),
}

impl From<JsValue> for DebugError {
    fn from(value: JsValue) -> Self {
        Self::GpuOperation(js_error_message(value))
    }
}
