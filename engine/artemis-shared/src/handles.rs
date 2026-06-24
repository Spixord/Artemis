#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct MeshHandle(pub u32);

impl Default for MeshHandle {
    fn default() -> Self {
        MeshHandle(u32::MAX)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct ObjectHandle(pub u32);

impl Default for ObjectHandle {
    fn default() -> Self {
        ObjectHandle(u32::MAX)
    }
}
