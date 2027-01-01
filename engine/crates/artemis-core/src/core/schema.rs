use crate::core::nodes::types::{
    CategoryDef, DomainDef, InputPort, NodeDef, NodeMetadata, OpTemplate, OutputPort,
    PortAttributes,
};
use artemis_plugin_api::NodeId;
use artemis_plugin_api::{PortDataType, PortDefaultValue, PortInputWidget, PortSelectOption};
use serde::Serialize;
use serde_json::Value;

#[derive(Debug, Clone, Serialize)]
pub struct RegistrySchema {
    pub domains: Vec<DomainSchema>,
}

#[derive(Debug, Clone, Serialize)]
pub struct DomainSchema {
    pub domain: DomainDef,
    pub categories: Vec<CategorySchema>,
}

#[derive(Debug, Clone, Serialize)]
pub struct CategorySchema {
    pub category: CategoryDef,
    pub nodes: Vec<NodeSchema>,
}

#[derive(Debug, Clone, Serialize)]
pub struct NodeSchema {
    pub id: NodeId,
    pub metadata: NodeMetadata,
    pub signature: NodeSignatureSchema,
    pub lowering: Vec<LoweringSchema>,
}

#[derive(Debug, Clone, Serialize)]
pub struct NodeSignatureSchema {
    pub inputs: Vec<PortSchema>,
    pub outputs: Vec<PortSchema>,
}

#[derive(Debug, Clone, Serialize)]
pub struct PortSchema {
    pub name: &'static str,
    pub data_type: PortDataTypeSchema,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub default: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub widget: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub options: Option<Vec<PortSelectOption>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub attributes: Option<PortAttributes>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "PascalCase")]
pub enum PortDataTypeSchema {
    Bool,
    Int,
    File,
    Float,
    Object,
    Collection,
    Vec3,
    Mesh,
    Selection,
    String,
}

#[derive(Debug, Clone, Serialize)]
pub struct LoweringSchema {
    pub op: u32,
    pub inputs: Vec<u32>,
    pub outputs: Vec<u32>,
}

pub fn data_type_schema(dt: &PortDataType) -> PortDataTypeSchema {
    match dt {
        PortDataType::Bool => PortDataTypeSchema::Bool,
        PortDataType::Int => PortDataTypeSchema::Int,
        PortDataType::File => PortDataTypeSchema::File,
        PortDataType::Float => PortDataTypeSchema::Float,
        PortDataType::Object => PortDataTypeSchema::Object,
        PortDataType::Collection => PortDataTypeSchema::Collection,
        PortDataType::Vec3 => PortDataTypeSchema::Vec3,
        PortDataType::Mesh => PortDataTypeSchema::Mesh,
        PortDataType::Selection => PortDataTypeSchema::Selection,
        PortDataType::String => PortDataTypeSchema::String,
    }
}

pub fn default_value_schema(def: &PortDefaultValue) -> Value {
    match def {
        PortDefaultValue::Bool(v) => serde_json::json!(v),
        PortDefaultValue::Int(v) => serde_json::json!(v),
        PortDefaultValue::Float(v) => serde_json::json!(v),
        PortDefaultValue::Vec3(v) => serde_json::json!(v),
        PortDefaultValue::String(v) => serde_json::json!(v),
    }
}

pub fn widget_schema(widget: Option<PortInputWidget>) -> Option<String> {
    match widget {
        Some(PortInputWidget::Text) => Some("text".to_string()),
        Some(PortInputWidget::Select) => Some("select".to_string()),
        None => None,
    }
}

pub fn core_input_port_schema(port: &InputPort) -> PortSchema {
    PortSchema {
        name: port.name,
        data_type: data_type_schema(&port.data_type),
        default: port.default_value.as_ref().map(default_value_schema),
        widget: widget_schema(port.widget),
        options: port.options.clone(),
        attributes: port.attributes.clone(),
    }
}

pub fn core_output_port_schema(port: &OutputPort) -> PortSchema {
    PortSchema {
        name: port.name,
        data_type: data_type_schema(&port.data_type),
        default: None,
        widget: None,
        options: None,
        attributes: None,
    }
}

pub fn lowering_schema(t: &OpTemplate) -> LoweringSchema {
    LoweringSchema {
        op: t.op as u32,
        inputs: t.inputs.to_vec(),
        outputs: t.outputs.to_vec(),
    }
}

pub fn core_node_schema(node: &NodeDef) -> NodeSchema {
    NodeSchema {
        id: node.id,
        metadata: NodeMetadata {
            label: node.metadata.label,
            description: node.metadata.description,
            category: node.metadata.category,
            visible: node.metadata.visible,
        },
        signature: NodeSignatureSchema {
            inputs: node
                .signature
                .inputs
                .iter()
                .map(core_input_port_schema)
                .collect(),
            outputs: node
                .signature
                .outputs
                .iter()
                .map(core_output_port_schema)
                .collect(),
        },
        lowering: node.lowering.iter().map(lowering_schema).collect(),
    }
}

pub fn core_category_schema(category: &CategoryDef, nodes: Vec<NodeSchema>) -> CategorySchema {
    CategorySchema {
        category: category.clone(),
        nodes,
    }
}

pub fn core_domain_schema(domain: &DomainDef, categories: Vec<CategorySchema>) -> DomainSchema {
    DomainSchema {
        domain: domain.clone(),
        categories,
    }
}
