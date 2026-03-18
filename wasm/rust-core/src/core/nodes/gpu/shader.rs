use crate::core::nodes::types::OpCode;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum ShaderLayoutType {
    Math,
    Geometry,
}

#[derive(Debug, Clone)]
pub struct ShaderDefinition {
    pub opcode: OpCode,
    pub source: &'static str,
    pub layout: ShaderLayoutType,
    pub entry_point: Option<&'static str>,
}
