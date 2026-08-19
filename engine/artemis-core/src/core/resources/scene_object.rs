use artemis_plugin_api::ObjectHandle;
use bytemuck::{Pod, Zeroable};
use glam::{Mat4, Quat, Vec3A};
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
    pub fn to_mat4(&self) -> Mat4 {
        Mat4::from_scale_rotation_translation(
            self.scale.into(),
            self.rotation,
            self.translation.into(),
        )
    }

    pub fn set_local(&mut self, translation: Vec3A, rotation_euler: Vec3A, scale: Vec3A) {
        self.translation = translation;
        self.rotation = Quat::from_euler(
            glam::EulerRot::XYZ,
            rotation_euler.x,
            rotation_euler.y,
            rotation_euler.z,
        );
        self.scale = scale;
    }
}

#[derive(Debug, Clone)]
pub struct SceneObject {
    pub name: String,
    pub transform: Transform,
    pub parent: Option<ObjectHandle>,
    pub children: Vec<ObjectHandle>,
    pub visible: bool,
    pub material_index: u32,
}

impl SceneObject {
    pub fn new(name: impl Into<String>) -> Self {
        Self {
            name: name.into(),
            transform: Transform::default(),
            parent: None,
            children: Vec::new(),
            visible: true,
            material_index: 0,
        }
    }

    pub fn local_matrix(&self) -> Mat4 {
        self.transform.to_mat4()
    }
}

impl Default for SceneObject {
    fn default() -> Self {
        Self::new("")
    }
}

#[repr(C)]
#[derive(Clone, Copy, Pod, Zeroable, Debug)]
pub struct MeshBatchRecord {
    pub mesh_id: u32,
    pub first_instance: u32,
    pub instance_count: u32,
    pub index_count: u32,
    pub first_index: u32,
    pub base_vertex: i32,
    pub _pad0: i32,
}

#[repr(C)]
#[derive(Clone, Copy, Pod, Zeroable, Debug)]
pub struct SceneObjectRecord {
    pub object_id: u32,
    pub mesh_id: u32,
    pub transform_index: u32,
    pub material_index: u32,
}

#[derive(Debug, Clone)]
pub struct SceneSnapshot {
    pub objects: Vec<SceneObjectRecord>,
    pub transforms: Vec<[f32; 16]>,
    pub batches: Vec<MeshBatchRecord>,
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

    pub fn world_matrix(&self, handle: ObjectHandle) -> Mat4 {
        fn recurse(pool: &SceneObjectPool, handle: ObjectHandle) -> Mat4 {
            let Some(obj) = pool.get(handle) else {
                return Mat4::IDENTITY;
            };

            let local = obj.local_matrix();
            match obj.parent {
                Some(parent) => recurse(pool, parent) * local,
                None => local,
            }
        }

        recurse(self, handle)
    }

    pub fn set_material_index(&mut self, handle: ObjectHandle, material_index: u32) {
        if let Some(obj) = self.objects.get_mut(&handle) {
            obj.material_index = material_index;
        }
    }

    pub fn material_index(&self, handle: ObjectHandle) -> Option<u32> {
        self.objects.get(&handle).map(|o| o.material_index)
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
