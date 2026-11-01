use crate::core::util::js::js_error_message;
use thiserror::Error;
use wasm_bindgen::JsValue;

#[derive(Debug, Error)]
pub enum OutlineError {
    #[error("Outline GPU operation failed: {0}")]
    GpuOperation(String),

    #[error("Outline resource missing: {0} not found")]
    NotFound(String),
}

impl From<JsValue> for OutlineError {
    fn from(value: JsValue) -> Self {
        Self::GpuOperation(js_error_message(value))
    }
}
