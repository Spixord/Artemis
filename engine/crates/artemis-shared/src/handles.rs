use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub struct MeshHandle(pub u32);

impl Default for MeshHandle {
    fn default() -> Self {
        MeshHandle(u32::MAX)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub struct ObjectHandle(pub u32);

impl Default for ObjectHandle {
    fn default() -> Self {
        ObjectHandle(u32::MAX)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize)]
#[repr(transparent)]
pub struct CollectionHandle(pub u32);

impl Default for CollectionHandle {
    fn default() -> Self {
        CollectionHandle(u32::MAX)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize)]
pub enum EntityHandle {
    Object(ObjectHandle),
    Collection(CollectionHandle),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize)]
#[repr(transparent)]
pub struct NodeHandle(pub u32);

impl Default for NodeHandle {
    fn default() -> Self {
        NodeHandle(u32::MAX)
    }
}
