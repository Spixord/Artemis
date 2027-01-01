use crate::core::picking::error::PickError;
use crate::core::util::js::js_error_message;
use thiserror::Error;
use wasm_bindgen::JsValue;

#[derive(Debug, Error)]
pub enum OverlayError {
    #[error(transparent)]
    Pick(#[from] PickError),

    #[error("Overlay resource missing: {0} not found")]
    NotFound(String),

    #[error("Overlay GPU operation failed: {0}")]
    GpuOperation(String),
}

impl From<JsValue> for OverlayError {
    fn from(value: JsValue) -> Self {
        Self::GpuOperation(js_error_message(value))
    }
}
