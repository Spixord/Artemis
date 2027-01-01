use crate::core::util::js::js_error_message;
use thiserror::Error;
use wasm_bindgen::JsValue;

#[derive(Debug, Error)]
pub enum SceneError {
    #[error("Scene resource missing: {0} not found")]
    NotFound(String),

    #[error("Scene GPU operation failed: {0}")]
    GpuOperation(String),
}

impl From<JsValue> for SceneError {
    fn from(value: JsValue) -> Self {
        Self::GpuOperation(js_error_message(value))
    }
}
