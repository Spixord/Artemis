use artemis_plugin_api::ObjectHandle;
use bytemuck::{Pod, Zeroable};
use glam::{Mat4, Quat, Vec3A};
use serde::Serialize;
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

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[repr(u8)]
pub enum SceneObjectKind {
    Object = 0,
    Model = 1,
    Group = 2,
    Mesh = 3,
}

impl Default for SceneObjectKind {
    fn default() -> Self {
        Self::Object
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct SceneOutlinerNode {
    pub object_id: u32,
    pub parent_id: Option<u32>,
    pub depth: u32,
    pub name: String,
    pub kind: SceneObjectKind,
    pub visible: bool,
    pub selectable: bool,
    pub material_index: u32,
    pub child_count: u32,
}

#[derive(Debug, Clone, Serialize)]
pub struct SceneOutlinerSnapshot {
    pub revision: u64,
    pub nodes: Vec<SceneOutlinerNode>,
}

#[derive(Debug, Clone)]
pub struct SceneObject {
    pub kind: SceneObjectKind,
    pub transform: Transform,
    pub parent: Option<ObjectHandle>,
    pub children: Vec<ObjectHandle>,
    pub visible: bool,
    pub material_index: u32,
}

impl SceneObject {
    pub fn new() -> Self {
        Self {
            kind: SceneObjectKind::Object,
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
        Self::new()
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

    pub fn set_kind(&mut self, handle: ObjectHandle, kind: SceneObjectKind) -> bool {
        let Some(object) = self.objects.get_mut(&handle) else {
            return false;
        };

        object.kind = kind;
        true
    }

    pub fn set_visible(&mut self, handle: ObjectHandle, visible: bool) -> bool {
        let Some(object) = self.objects.get_mut(&handle) else {
            return false;
        };

        object.visible = visible;
        true
    }

    pub fn contains(&self, handle: ObjectHandle) -> bool {
        self.objects.contains_key(&handle)
    }

    pub fn child_count(&self, handle: ObjectHandle) -> usize {
        self.objects
            .get(&handle)
            .map(|object| object.children.len())
            .unwrap_or(0)
    }

    pub fn is_descendant_of(&self, candidate: ObjectHandle, ancestor: ObjectHandle) -> bool {
        let mut current = self.objects.get(&candidate).and_then(|o| o.parent);

        while let Some(parent) = current {
            if parent == ancestor {
                return true;
            }

            current = self.objects.get(&parent).and_then(|o| o.parent);
        }

        false
    }

    pub fn roots_sorted(&self) -> Vec<ObjectHandle> {
        let mut roots: Vec<ObjectHandle> = self
            .objects
            .iter()
            .filter_map(|(&handle, object)| object.parent.is_none().then_some(handle))
            .collect();

        roots.sort_by_key(|handle| handle.0);
        roots
    }

    pub fn build_outliner_nodes(
        &self,
        node_names: &HashMap<u32, String>,
        object_to_node: &HashMap<ObjectHandle, u32>,
        selectable: impl Fn(&SceneObject) -> bool,
    ) -> Vec<SceneOutlinerNode> {
        let mut nodes = Vec::with_capacity(self.objects.len());

        fn visit(
            pool: &SceneObjectPool,
            handle: ObjectHandle,
            depth: u32,
            node_names: &HashMap<u32, String>,
            object_to_node: &HashMap<ObjectHandle, u32>,
            selectable: &impl Fn(&SceneObject) -> bool,
            output: &mut Vec<SceneOutlinerNode>,
        ) {
            let Some(object) = pool.get(handle) else {
                return;
            };

            let node_id = object_to_node
                .get(&handle)
                .copied()
                .unwrap_or_else(|| panic!("SceneObject {} has no owning node", handle.0));

            let name = node_names
                .get(&node_id)
                .cloned()
                .unwrap_or_else(|| panic!("Scene node {} has no registered name", node_id));

            output.push(SceneOutlinerNode {
                object_id: handle.0,
                parent_id: object.parent.map(|parent| parent.0),
                depth,
                name,
                kind: object.kind,
                visible: object.visible,
                selectable: selectable(object),
                material_index: object.material_index,
                child_count: object.children.len() as u32,
            });

            for &child in &object.children {
                visit(
                    pool,
                    child,
                    depth + 1,
                    node_names,
                    object_to_node,
                    selectable,
                    output,
                );
            }
        }

        for root in self.roots_sorted() {
            visit(
                self,
                root,
                0,
                node_names,
                object_to_node,
                &selectable,
                &mut nodes,
            );
        }

        nodes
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

    pub fn set_parent(
        &mut self,
        handle: ObjectHandle,
        new_parent: Option<ObjectHandle>,
    ) -> Result<bool, String> {
        if !self.objects.contains_key(&handle) {
            return Err(format!("object {} does not exist", handle.0));
        }

        if let Some(parent) = new_parent {
            if !self.objects.contains_key(&parent) {
                return Err(format!("parent {} does not exist", parent.0));
            }

            if parent == handle {
                return Err("object cannot be parented to itself".to_string());
            }

            if self.is_descendant_of(parent, handle) {
                return Err(format!(
                    "cannot parent object {} under its descendant {}",
                    handle.0, parent.0
                ));
            }
        }

        let old_parent = self.objects.get(&handle).and_then(|o| o.parent);

        if old_parent == new_parent {
            return Ok(false);
        }

        if let Some(old_parent_handle) = old_parent {
            if let Some(parent) = self.objects.get_mut(&old_parent_handle) {
                parent.children.retain(|&child| child != handle);
            }
        }

        if let Some(new_parent_handle) = new_parent {
            let parent = self
                .objects
                .get_mut(&new_parent_handle)
                .ok_or_else(|| format!("parent {} does not exist", new_parent_handle.0))?;

            if !parent.children.contains(&handle) {
                parent.children.push(handle);
            }
        }

        if let Some(object) = self.objects.get_mut(&handle) {
            object.parent = new_parent;
        }

        Ok(true)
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
