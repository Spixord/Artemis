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

    pub fn apply_delta(&mut self, translation: Vec3A, rotation_euler: Vec3A, scale_delta: Vec3A) {
        self.translation += translation;

        let delta_rot = Quat::from_euler(
            glam::EulerRot::XYZ,
            rotation_euler.x,
            rotation_euler.y,
            rotation_euler.z,
        );

        self.rotation = delta_rot * self.rotation;

        self.scale *= scale_delta;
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
    pub _pad0: u32,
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

    pub fn reset_all_transforms(&mut self) {
        for obj in self.objects.values_mut() {
            obj.transform = Transform::default();
        }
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
