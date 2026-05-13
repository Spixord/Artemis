use crate::handles::MeshHandle;
use crate::ids::{NodeId, PortId};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[non_exhaustive]
pub enum PortDirection {
    Input,
    Output,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[non_exhaustive]
pub enum PortDataType {
    Any,
    Float,
    Int,
    Bool,
    Vec2,
    Vec3,
    Vec4,
    String,
    Bytes,
    Json,
    Mesh,
    Selection,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", content = "value")]
#[non_exhaustive]
pub enum PortValue {
    Float(f32),
    Int(i64),
    Bool(bool),
    Vec2([f32; 2]),
    Vec3([f32; 3]),
    Vec4([f32; 4]),
    String(String),
    Bytes(Vec<u8>),
    Json(serde_json::Value),
    Mesh(Option<MeshHandle>),
    Selection(Vec<u32>),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[non_exhaustive]
pub enum PortWidget {
    None,
    Text,
    Number,
    Slider,
    Toggle,
    Vec2,
    Vec3,
    Vec4,
    Color,
    File,
    Dropdown,
    MeshRef,
    Selection,
    Custom(String),
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PortSpec {
    pub id: PortId,
    pub name: String,
    pub direction: PortDirection,
    pub data_type: PortDataType,
    pub default_value: Option<PortValue>,
    pub widget: PortWidget,
    pub optional: bool,
    pub metadata: serde_json::Value,
}

impl PortSpec {
    pub fn input(id: PortId, name: impl Into<String>, data_type: PortDataType) -> Self {
        Self {
            id,
            name: name.into(),
            direction: PortDirection::Input,
            data_type,
            default_value: None,
            widget: PortWidget::None,
            optional: false,
            metadata: serde_json::Value::Null,
        }
    }

    pub fn output(id: PortId, name: impl Into<String>, data_type: PortDataType) -> Self {
        Self {
            id,
            name: name.into(),
            direction: PortDirection::Output,
            data_type,
            default_value: None,
            widget: PortWidget::None,
            optional: false,
            metadata: serde_json::Value::Null,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub struct PortRef {
    pub node: NodeId,
    pub port: PortId,
}
