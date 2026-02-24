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

impl ShaderDefinition {
    pub fn new(opcode: OpCode, source: &'static str, layout: ShaderLayoutType) -> Self {
        Self {
            opcode,
            source,
            layout,
            entry_point: Some("main"),
        }
    }

    pub fn with_entry_point(
        opcode: OpCode,
        source: &'static str,
        layout: ShaderLayoutType,
        entry_point: &'static str,
    ) -> Self {
        Self {
            opcode,
            source,
            layout,
            entry_point: Some(entry_point),
        }
    }
}
