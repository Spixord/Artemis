use crate::core::util::js::js_error_message;
use thiserror::Error;
use wasm_bindgen::JsValue;

#[derive(Debug, Error)]
pub enum MaterialXError {
    #[error("MaterialX program missing")]
    ProgramMissing,

    #[error("MaterialX '{type}' '{name}' not found")]
    NotFound { r#type: String, name: String },

    #[error("MaterialX resource '{name}' has the wrong type: expected {expected}")]
    ResourceTypeMismatch {
        name: String,
        expected: &'static str,
    },

    #[error(
        "MaterialX buffer '{name}' write exceeds capacity: buffer size {buffer_size} bytes, write size {write_size} bytes"
    )]
    BufferWriteOutOfBounds {
        name: String,
        buffer_size: usize,
        write_size: usize,
    },

    #[error("MaterialX WGSL error: {0}")]
    WGSLInvalid(String),

    #[error("MaterialX manifest error: {0}")]
    ManifestInvalid(String),

    #[error("Duplicate MaterialX binding: {0}")]
    DuplicateBinding(String),

    #[error("Duplicate MaterialX parameter: {0}")]
    DuplicateParameter(String),

    #[error("Unsupported MaterialX parameter: {0}")]
    UnsupportedParameter(String),

    #[error("MaterialX parameter '{name}' requires exactly {expected} bytes, got {actual}")]
    ParameterSizeMismatch {
        name: String,
        expected: usize,
        actual: usize,
    },

    #[error("MaterialX texture dimension mismatch: expected {expected}, got {actual}")]
    TextureDimensionMismatch { expected: usize, actual: usize },

    #[error("MaterialX binding group error: {0}")]
    InvalidBindingGroup(String),

    #[error("MaterialX layout error: {0}")]
    InvalidLayout(String),

    #[error("MaterialX GPU operation failed: {0}")]
    GpuOperation(String),
}

impl From<JsValue> for MaterialXError {
    fn from(value: JsValue) -> Self {
        Self::GpuOperation(js_error_message(value))
    }
}
