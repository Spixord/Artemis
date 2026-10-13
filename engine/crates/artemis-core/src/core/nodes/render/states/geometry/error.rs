use thiserror::Error;
use wasm_bindgen::JsValue;
use crate::core::util::js::js_error_message;

#[derive(Debug, Error)]
pub enum GeometryError {
    #[error("GPU resource missing: {0} not found")]
    NotFound(String),

    #[error("failed to create geometry layout: {0}")]
    GeometryLayout(String),

    #[error("failed to create read-only geometry layout: {0}")]
    GeometryLayoutReadOnly(String),

    #[error("failed to create parameter buffer: {0}")]
    ParamBuffer(String),

    #[error("failed to create position buffer: {0}")]
    PositionBuffer(String),

    #[error("failed to create normal buffer: {0}")]
    NormalBuffer(String),

    #[error("failed to create UV buffer: {0}")]
    UvBuffer(String),

    #[error("failed to create index buffer: {0}")]
    IndexBuffer(String),

    #[error("failed to create tangent buffer: {0}")]
    TangentBuffer(String),

    #[error("Geometry GPU operation failed: {0}")]
    GpuOperation(String),
}

impl From<JsValue> for GeometryError {
    fn from(value: JsValue) -> Self {
        Self::GpuOperation(js_error_message(value))
    }
}
