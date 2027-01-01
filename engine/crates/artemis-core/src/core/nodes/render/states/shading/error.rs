use crate::core::util::js::js_error_message;
use thiserror::Error;
use wasm_bindgen::JsValue;

#[derive(Debug, Error)]
pub enum ShadingError {
    #[error("Shading resource missing: {0} not found")]
    NotFound(String),

    #[error("Shading GPU operation failed: {0}")]
    GpuOperation(String),
}

impl From<JsValue> for ShadingError {
    fn from(value: JsValue) -> Self {
        Self::GpuOperation(js_error_message(value))
    }
}
