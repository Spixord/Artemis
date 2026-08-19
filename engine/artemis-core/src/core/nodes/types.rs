use crate::core::domains::modeling::runtime::edit::bevel::plans::BevelPlan;
use crate::core::domains::modeling::runtime::edit::extrude::plans::ExtrudePlan;
use crate::core::domains::modeling::runtime::edit::inset::plans::InsetPlan;
use artemis_plugin_api::{
    CategoryId, DomainId, ExecutionPolicy, NodeId, PortDataType, PortDefaultValue, PortInputWidget,
    PortSelectOption, ViewSemantics,
};
use serde::{Deserialize, Serialize};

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

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct InputPort {
    pub name: &'static str,
    pub data_type: PortDataType,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub default_value: Option<PortDefaultValue>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub widget: Option<PortInputWidget>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub options: Option<Vec<PortSelectOption>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub attributes: Option<PortAttributes>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct PortAttributes {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub uimin: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub uimax: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub uisoftmin: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub uisoftmax: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub uistep: Option<f64>,
}

impl PortAttributes {
    pub const fn none() -> Self {
        Self {
            uimin: None,
            uimax: None,
            uisoftmin: None,
            uisoftmax: None,
            uistep: None,
        }
    }

    pub const fn numeric(
        uimin: Option<f64>,
        uimax: Option<f64>,
        uisoftmin: Option<f64>,
        uisoftmax: Option<f64>,
        uistep: Option<f64>,
    ) -> Self {
        Self {
            uimin,
            uimax,
            uisoftmin,
            uisoftmax,
            uistep,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct OutputPort {
    pub name: &'static str,
    pub data_type: PortDataType,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Hash)]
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
    Transform = 21,
    ReferenceImage = 22,
    Inset = 23,
    Bevel = 24,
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
            21 => Ok(OpCode::Transform),
            22 => Ok(OpCode::ReferenceImage),
            23 => Ok(OpCode::Inset),
            24 => Ok(OpCode::Bevel),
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
    Inset(InsetPlan),
    Bevel(BevelPlan),
}

impl OpPlan {
    pub fn as_extrude(&self) -> Option<&ExtrudePlan> {
        match self {
            OpPlan::Extrude(plan) => Some(plan),
            _ => None,
        }
    }

    pub fn as_inset(&self) -> Option<&InsetPlan> {
        match self {
            OpPlan::Inset(plan) => Some(plan),
            _ => None,
        }
    }

    pub fn as_bevel(&self) -> Option<&BevelPlan> {
        match self {
            OpPlan::Bevel(plan) => Some(plan),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct GeometryRequirements {
    pub input_port: Option<u32>,
    pub topology: bool,
    pub topology_geometry: bool,
    pub indices: bool,
    pub normals: bool,
    pub tangents: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct NodeDef {
    pub id: NodeId,
    pub metadata: NodeMetadata,
    pub signature: NodeSignature,
    pub lowering: &'static [OpTemplate],
    pub view: ViewSemantics,
    pub exec_policy: ExecutionPolicy,
    pub geometry_requirements: GeometryRequirements,
}
