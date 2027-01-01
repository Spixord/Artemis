use crate::core::util::js::js_error_message;
use thiserror::Error;
use wasm_bindgen::JsValue;

#[derive(Debug, Error)]
pub enum PickError {
    #[error("Pick resource missing: {0} not found")]
    NotFound(String),

    #[error("Pick GPU operation failed: {0}")]
    GpuOperation(String),
}

impl From<JsValue> for PickError {
    fn from(value: JsValue) -> Self {
        Self::GpuOperation(js_error_message(value))
    }
}
