use artemis_plugin_api::{MeshHandle, ObjectHandle};
use glam::{Quat, Vec3A};
use std::collections::HashMap;

#[derive(Debug, Clone)]
pub struct Transform {
    pub translation: Vec3A,
    pub rotation: Quat,
    pub scale: Vec3A,
}

impl Default for Transform {
    fn default() -> Self {
        Self {
            translation: Vec3A::ZERO,
            rotation: Quat::IDENTITY,
            scale: Vec3A::ONE,
        }
    }
}

impl Transform {
    pub fn to_mat4(&self) -> glam::Mat4 {
        glam::Mat4::from_scale_rotation_translation(
            self.scale.into(),
            self.rotation,
            self.translation.into(),
        )
    }
}

#[derive(Debug, Clone)]
pub struct SceneObject {
    pub name: String,
    pub transform: Transform,
    pub parent: Option<ObjectHandle>,
    pub children: Vec<ObjectHandle>,
    pub visible: bool,
}

impl SceneObject {
    pub fn new(name: impl Into<String>) -> Self {
        Self {
            name: name.into(),
            transform: Transform::default(),
            parent: None,
            children: Vec::new(),
            visible: true,
        }
    }
}

impl Default for SceneObject {
    fn default() -> Self {
        Self::new("")
    }
}

pub struct SceneObjectPool {
    objects: HashMap<ObjectHandle, SceneObject>,
}

impl SceneObjectPool {
    pub fn new() -> Self {
        Self {
            objects: HashMap::new(),
        }
    }

    pub fn insert(&mut self, handle: ObjectHandle, obj: SceneObject) {
        self.objects.insert(handle, obj);
    }

    pub fn get(&self, handle: ObjectHandle) -> Option<&SceneObject> {
        self.objects.get(&handle)
    }

    pub fn get_mut(&mut self, handle: ObjectHandle) -> Option<&mut SceneObject> {
        self.objects.get_mut(&handle)
    }

    pub fn remove(&mut self, handle: ObjectHandle) {
        if let Some(obj) = self.objects.remove(&handle) {
            // detach from parent
            if let Some(parent_handle) = obj.parent {
                if let Some(parent) = self.objects.get_mut(&parent_handle) {
                    parent.children.retain(|&c| c != handle);
                }
            }
            // orphan children
            for child_handle in obj.children {
                if let Some(child) = self.objects.get_mut(&child_handle) {
                    child.parent = None;
                }
            }
        }
    }

    pub fn set_parent(&mut self, handle: ObjectHandle, new_parent: Option<ObjectHandle>) {
        // detach from old parent
        let old_parent = self.objects.get(&handle).and_then(|o| o.parent);
        if let Some(op) = old_parent {
            if let Some(p) = self.objects.get_mut(&op) {
                p.children.retain(|&c| c != handle);
            }
        }
        // set new parent
        if let Some(np) = new_parent {
            if let Some(p) = self.objects.get_mut(&np) {
                if !p.children.contains(&handle) {
                    p.children.push(handle);
                }
            }
        }
        if let Some(obj) = self.objects.get_mut(&handle) {
            obj.parent = new_parent;
        }
    }

    /// All root objects (no parent)
    pub fn roots(&self) -> impl Iterator<Item = ObjectHandle> + '_ {
        self.objects
            .iter()
            .filter_map(|(&h, o)| o.parent.is_none().then_some(h))
    }

    pub fn len(&self) -> usize {
        self.objects.len()
    }
}

impl Default for SceneObjectPool {
    fn default() -> Self {
        Self::new()
    }
}
