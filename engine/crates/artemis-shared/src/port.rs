use crate::handles::{CollectionHandle, MeshHandle, ObjectHandle};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum PortDataType {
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

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub enum PortDefaultValue {
    Bool(bool),
    Int(i32),
    Float(f32),
    Vec3([f32; 3]),
    String(&'static str),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum PortInputWidget {
    Text,
    Select,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct PortSelectOption {
    pub value: i32,
    pub label: &'static str,
}

/// Runtime value flowing through a port
#[derive(Debug, Clone)]
pub enum PortRuntimeValue {
    Bool(bool),
    Int(i32),
    Float(f32),
    List(Vec<PortRuntimeValue>),
    Mesh(MeshHandle),
    Object(ObjectHandle),
    Collection(CollectionHandle),
    String(String),
    Selection,
    Vec3([f32; 3]),
    Null,
}
