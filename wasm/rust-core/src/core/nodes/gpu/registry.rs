use crate::core::nodes::types::OpCode;
use once_cell::sync::Lazy;
use std::collections::HashMap;
use std::sync::Mutex;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum ShaderLayoutType {
    Math,
    Geometry,
}

#[derive(Debug, Clone)]
pub struct ShaderDefinition {
    pub source: &'static str,
    pub layout: ShaderLayoutType,
    pub entry_point: Option<&'static str>,
}

pub static SHADER_REGISTRY: Lazy<Mutex<HashMap<OpCode, ShaderDefinition>>> =
    Lazy::new(|| Mutex::new(HashMap::new()));

pub fn register_shader(op: OpCode, source: &'static str, layout: ShaderLayoutType) {
    let mut reg = SHADER_REGISTRY.lock().expect("Shader registry poisoned");
    reg.insert(
        op,
        ShaderDefinition {
            source,
            layout,
            entry_point: Some("main"),
        },
    );
}

/// Return a cloned snapshot of the registry so callers can drop the lock before heavy work.
pub fn snapshot_shader_defs() -> Vec<(OpCode, ShaderDefinition)> {
    let reg = SHADER_REGISTRY.lock().expect("Shader registry poisoned");
    reg.iter().map(|(k, v)| (*k, v.clone())).collect()
}
