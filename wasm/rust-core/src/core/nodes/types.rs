use crate::core::domains::modeling::runtime::edit::plans::ExtrudePlan;
use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize, Deserialize, Clone, Copy, Hash, PartialEq, Eq)]
pub struct DomainId(pub u32);

#[derive(Debug, Serialize, Deserialize, Clone, Copy, Hash, PartialEq, Eq)]
pub struct CategoryId(pub u32);

#[derive(Debug, Serialize, Deserialize, Clone, Copy, Hash, PartialEq, Eq)]
pub struct NodeId(pub u32);

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct DomainDef {
    pub id: DomainId,
    pub name: &'static str,
    pub description: &'static str,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct CategoryDef {
    pub id: CategoryId,
    pub domain: DomainId,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub parents: Vec<CategoryId>,
    pub name: &'static str,
    pub description: &'static str,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct NodeMetadata {
    pub label: &'static str,
    pub description: &'static str,
    pub category: CategoryId,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub visible: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct NodeSignature {
    pub inputs: Vec<InputPort>,
    pub outputs: Vec<OutputPort>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum DataType {
    Bool,
    Int,
    Float,
    Vec3,
    Mesh,
    Selection,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub enum DefaultValue {
    Bool(bool),
    Int(i32),
    Float(f32),
    Vec3([f32; 3]),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum InputWidget {
    Text,
    Select,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct SelectOption {
    pub value: i32,
    pub label: &'static str,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct InputPort {
    pub name: &'static str,
    pub data_type: DataType,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub default: Option<DefaultValue>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub widget: Option<InputWidget>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub options: Option<Vec<SelectOption>>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct OutputPort {
    pub name: &'static str,
    pub data_type: DataType,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum DisplayBinding {
    Input { port: u32 },
    Output { port: u32 },
    None,
}

impl Default for DisplayBinding {
    fn default() -> Self {
        DisplayBinding::None
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct ViewSemantics {
    #[serde(default)]
    pub display: DisplayBinding,
    #[serde(default)]
    pub overlay: DisplayBinding,
    #[serde(default = "default_true")]
    pub pickable: bool,
}

fn default_true() -> bool {
    true
}

impl Default for ViewSemantics {
    fn default() -> Self {
        Self {
            display: DisplayBinding::None,
            overlay: DisplayBinding::None,
            pickable: true,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Hash)]
#[repr(u32)]
pub enum OpCode {
    GenerateCube = 0,
    GeneratePlane = 1,
    GenerateSphere = 2,
    GenerateCylinder = 3,
    GenerateCone = 4,
    GenerateTorus = 5,
    SelectElements = 10,
    SourceProxy = 11,
    Extrude = 20,
}

impl TryFrom<u32> for OpCode {
    type Error = ();

    fn try_from(v: u32) -> Result<Self, Self::Error> {
        match v {
            0 => Ok(OpCode::GenerateCube),
            1 => Ok(OpCode::GeneratePlane),
            2 => Ok(OpCode::GenerateSphere),
            3 => Ok(OpCode::GenerateCylinder),
            4 => Ok(OpCode::GenerateCone),
            5 => Ok(OpCode::GenerateTorus),
            10 => Ok(OpCode::SelectElements),
            11 => Ok(OpCode::SourceProxy),
            20 => Ok(OpCode::Extrude),
            _ => Err(()),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct OpTemplate {
    pub op: OpCode,
    pub inputs: &'static [u32],
    pub outputs: &'static [u32],
}

pub enum OpPlan {
    Extrude(ExtrudePlan),
}

impl OpPlan {
    pub fn as_extrude(&self) -> Option<&ExtrudePlan> {
        match self {
            OpPlan::Extrude(plan) => Some(plan),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct NodeDef {
    pub id: NodeId,
    pub metadata: NodeMetadata,
    pub signature: NodeSignature,
    pub lowering: &'static [OpTemplate],
    pub view: ViewSemantics,
}
