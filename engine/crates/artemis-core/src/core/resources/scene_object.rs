use crate::core::resources::pools::MeshPool;
use crate::core::runtime::graph::types::GraphScope;
use artemis_plugin_api::{CollectionHandle, EntityHandle, MeshHandle, NodeHandle, ObjectHandle};
use bytemuck::{Pod, Zeroable};
use glam::{Mat4, Quat, Vec3A};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::collections::{HashMap, HashSet};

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
pub enum SceneEntity {
    Object {
        name: String,
        parent: Option<CollectionHandle>,
        visible: bool,
        transform: Transform,
        material_index: u32,
        meshes: Vec<MeshHandle>,
        display_mesh: Option<MeshHandle>,
        owner_node: Option<NodeHandle>,
    },

    Collection {
        name: String,
        parent: Option<CollectionHandle>,
        visible: bool,
        children: Vec<EntityHandle>,
        owner_node: Option<NodeHandle>,
    },
}

#[derive(Debug, Clone, Copy, Default)]
pub struct NodeSceneBinding {
    pub object: Option<ObjectHandle>,
    pub collection: Option<CollectionHandle>,

    /// Primary mesh produced by the node.
    pub mesh: Option<MeshHandle>,
}

#[derive(Debug, Clone, Copy)]
struct ScopeBinding {
    collection: CollectionHandle,
    /// Parent scope last applied to the collection (`None` = Scene Collection).
    parent: Option<u32>,
}

pub struct SceneEntityPool {
    entities: Vec<Option<SceneEntity>>,

    next_entity_id: u32,
    live_entity_count: usize,

    revision: u64,
    render_revision: u64,

    scene_root: CollectionHandle,

    /// primary scene resources.
    node_bindings: HashMap<NodeHandle, NodeSceneBinding>,

    /// Subgraph scope id to scene collection.
    scope_bindings: HashMap<u32, ScopeBinding>,

    /// Scope each node had when scopes were last synchronized.
    node_scopes: HashMap<u32, Option<u32>>,
}

struct HostExport {
    nodes: Vec<serde_json::Value>,
    meshes: Vec<serde_json::Value>,
    slots: HashMap<MeshHandle, usize>,
    body: Vec<u8>,
}

impl HostExport {
    fn mesh_slot(&mut self, pool: &MeshPool, handle: MeshHandle) -> Option<usize> {
        if let Some(&slot) = self.slots.get(&handle) {
            return Some(slot);
        }
        let mesh = pool.get(handle)?;
        let indices = mesh.triangulate_loops(); // always valid; `indices()` can be stale until prepare_for_upload
        if mesh.positions().is_empty() || indices.is_empty() {
            return None;
        }
        let slot = self.meshes.len();
        self.meshes.push(json!({
            "vertex_count": mesh.positions().len(),
            "index_count": indices.len(),
        }));
        for p in mesh.positions() {
            for f in [p.x, p.y, p.z] {
                self.body.extend_from_slice(&f.to_le_bytes());
            }
        }
        self.body.extend_from_slice(bytemuck::cast_slice(&indices)); // &[u32] is Pod
        self.slots.insert(handle, slot);
        Some(slot)
    }
}

impl SceneEntityPool {
    pub fn new() -> Self {
        let scene_root = CollectionHandle(1);

        // Slot 0 is intentionally unused.
        let mut entities = vec![None, None];

        entities[1] = Some(SceneEntity::Collection {
            name: "Scene Collection".into(),
            parent: None,
            visible: true,
            children: Vec::new(),
            owner_node: None,
        });

        Self {
            entities,

            // ID 1 belongs permanently to Scene Collection.
            next_entity_id: 2,
            live_entity_count: 1,

            revision: 0,
            render_revision: 0,

            scene_root,

            node_bindings: HashMap::new(),
            scope_bindings: HashMap::new(),
            node_scopes: HashMap::new(),
        }
    }

    /// Header JSON + binary body for the 3ds Max plugin. Nodes are pre-order, parents first.
    pub fn export_for_host(&self, mesh_pool: &MeshPool) -> (serde_json::Value, Vec<u8>) {
        let mut out = HostExport {
            nodes: Vec::new(),
            meshes: Vec::new(),
            slots: HashMap::new(),
            body: Vec::new(),
        };
        self.export_entity(
            EntityHandle::Collection(self.scene_root),
            None,
            mesh_pool,
            &mut out,
        );
        (
            json!({ "nodes": out.nodes, "meshes": out.meshes }),
            out.body,
        )
    }

    fn export_entity(
        &self,
        handle: EntityHandle,
        parent: Option<usize>,
        mesh_pool: &MeshPool,
        out: &mut HostExport,
    ) {
        let index = out.nodes.len();
        match (handle, self.get(handle)) {
            (
                _,
                Some(SceneEntity::Collection {
                    name,
                    visible,
                    children,
                    ..
                }),
            ) => {
                out.nodes.push(json!({
                    "kind": "collection", "name": name, "parent": parent, "visible": visible,
                }));
                for &child in children {
                    self.export_entity(child, Some(index), mesh_pool, out);
                }
            }
            (
                EntityHandle::Object(object),
                Some(SceneEntity::Object {
                    name,
                    visible,
                    meshes,
                    ..
                }),
            ) => {
                out.nodes.push(json!({
                    "kind": "object", "name": name, "parent": parent, "visible": visible,
                    "matrix": self.world_matrix(object).to_cols_array(),
                }));
                for &mesh in meshes {
                    let Some(slot) = out.mesh_slot(mesh_pool, mesh) else {
                        continue;
                    };
                    out.nodes.push(json!({
                        "kind": "mesh", "name": format!("{name}_mesh{}", mesh.0),
                        "parent": index, "visible": visible, "mesh": slot,
                    }));
                }
            }
            _ => {}
        }
    }

    pub fn revision(&self) -> u64 {
        self.revision
    }

    /// Bumped on every change that alters what the GPU scene snapshot contains:
    /// objects, display meshes, materials, transforms.
    pub fn render_revision(&self) -> u64 {
        self.render_revision
    }

    pub fn touch(&mut self) {
        self.revision = self.revision.wrapping_add(1);
        self.render_revision = self.render_revision.wrapping_add(1);
    }

    pub fn touch_render(&mut self) {
        self.render_revision = self.render_revision.wrapping_add(1);
    }

    fn allocate_entity(&mut self, entity: SceneEntity) -> u32 {
        let id = self.next_entity_id;

        self.next_entity_id = self
            .next_entity_id
            .checked_add(1)
            .expect("scene entity handle exhausted");

        debug_assert_eq!(
            id as usize,
            self.entities.len(),
            "entity IDs must remain monotonic and indexed"
        );

        self.entities.push(Some(entity));
        self.live_entity_count += 1;

        id
    }

    fn entity_ref(&self, handle: EntityHandle) -> Option<&SceneEntity> {
        let id = match handle {
            EntityHandle::Object(handle) => handle.0,
            EntityHandle::Collection(handle) => handle.0,
        };

        self.entities.get(id as usize)?.as_ref()
    }

    fn entity_mut(&mut self, handle: EntityHandle) -> Option<&mut SceneEntity> {
        let id = match handle {
            EntityHandle::Object(handle) => handle.0,
            EntityHandle::Collection(handle) => handle.0,
        };

        self.entities.get_mut(id as usize)?.as_mut()
    }

    pub fn create_object(&mut self, name: impl Into<String>) -> ObjectHandle {
        self.create_object_in(name, Some(self.scene_root))
    }

    pub fn create_collection(&mut self, name: impl Into<String>) -> CollectionHandle {
        self.create_collection_in(name, Some(self.scene_root))
    }

    pub fn create_object_in(
        &mut self,
        name: impl Into<String>,
        parent: Option<CollectionHandle>,
    ) -> ObjectHandle {
        let parent = parent.unwrap_or(self.scene_root);

        if !self.collection(parent).is_some() {
            panic!("cannot create object under missing collection {}", parent.0);
        }

        let entity = SceneEntity::Object {
            name: name.into(),
            parent: Some(parent),
            visible: true,
            transform: Transform::default(),
            material_index: 0,
            meshes: Vec::new(),
            display_mesh: None,
            owner_node: None,
        };

        let id = self.allocate_entity(entity);
        let handle = ObjectHandle(id);

        self.link_to_parent(Some(parent), EntityHandle::Object(handle));

        self.touch();

        handle
    }

    pub fn create_collection_in(
        &mut self,
        name: impl Into<String>,
        parent: Option<CollectionHandle>,
    ) -> CollectionHandle {
        let parent = parent.unwrap_or(self.scene_root);

        if !self.collection(parent).is_some() {
            panic!(
                "cannot create collection under missing collection {}",
                parent.0
            );
        }

        let entity = SceneEntity::Collection {
            name: name.into(),
            parent: Some(parent),
            visible: true,
            children: Vec::new(),
            owner_node: None,
        };

        let id = self.allocate_entity(entity);
        let handle = CollectionHandle(id);

        self.link_to_parent(Some(parent), EntityHandle::Collection(handle));

        self.touch();

        handle
    }

    fn link_to_parent(&mut self, parent: Option<CollectionHandle>, child: EntityHandle) {
        let Some(parent) = parent else {
            return;
        };

        let Some(SceneEntity::Collection { children, .. }) = self
            .entities
            .get_mut(parent.0 as usize)
            .and_then(|slot| slot.as_mut())
        else {
            panic!("parent collection {} does not exist", parent.0);
        };

        children.push(child);
    }

    pub fn get(&self, handle: EntityHandle) -> Option<&SceneEntity> {
        self.entity_ref(handle)
    }

    pub fn get_mut(&mut self, handle: EntityHandle) -> Option<&mut SceneEntity> {
        self.entity_mut(handle)
    }

    pub fn contains(&self, handle: EntityHandle) -> bool {
        self.entity_ref(handle).is_some()
    }

    pub fn len(&self) -> usize {
        self.live_entity_count
    }

    // -------------------------------------------------------------------------
    // Typed access
    // -------------------------------------------------------------------------

    pub fn object(&self, handle: ObjectHandle) -> Option<&SceneEntity> {
        self.get(EntityHandle::Object(handle))
    }

    pub fn object_mut(&mut self, handle: ObjectHandle) -> Option<&mut SceneEntity> {
        self.get_mut(EntityHandle::Object(handle))
    }

    pub fn collection(&self, handle: CollectionHandle) -> Option<&SceneEntity> {
        self.get(EntityHandle::Collection(handle))
    }

    pub fn collection_mut(&mut self, handle: CollectionHandle) -> Option<&mut SceneEntity> {
        self.get_mut(EntityHandle::Collection(handle))
    }

    pub fn visible(&self, handle: EntityHandle) -> Option<bool> {
        match self.get(handle)? {
            SceneEntity::Object { visible, .. } => Some(*visible),
            SceneEntity::Collection { visible, .. } => Some(*visible),
        }
    }

    pub fn set_visible(&mut self, handle: EntityHandle, visible: bool) -> bool {
        let Some(entity) = self.entity_mut(handle) else {
            return false;
        };

        let changed = match entity {
            SceneEntity::Object {
                visible: current, ..
            }
            | SceneEntity::Collection {
                visible: current, ..
            } => {
                if *current != visible {
                    *current = visible;
                    true
                } else {
                    false
                }
            }
        };

        if changed {
            self.touch();
        }

        true
    }

    fn effectively_visible(&self, handle: EntityHandle) -> bool {
        let mut current = Some(handle);

        while let Some(entity) = current {
            if !self.visible(entity).unwrap_or(false) {
                return false;
            }

            current = self.parent(entity);
        }

        true
    }

    pub fn rename(&mut self, handle: EntityHandle, name: &str) -> bool {
        let Some(entity) = self.entity_mut(handle) else {
            return false;
        };

        let current = match entity {
            SceneEntity::Object { name, .. } | SceneEntity::Collection { name, .. } => name,
        };

        if current.as_str() == name {
            return false;
        }

        *current = name.to_owned();
        self.touch();

        true
    }

    pub fn parent(&self, handle: EntityHandle) -> Option<EntityHandle> {
        match self.get(handle)? {
            SceneEntity::Object { parent, .. } => parent.map(EntityHandle::Collection),
            SceneEntity::Collection { parent, .. } => parent.map(EntityHandle::Collection),
        }
    }

    pub fn set_parent(
        &mut self,
        handle: EntityHandle,
        new_parent: Option<CollectionHandle>,
    ) -> Result<bool, String> {
        if !self.contains(handle) {
            return Err(format!("entity {:?} does not exist", handle));
        }

        // Every non-root entity must live under Scene Collection or
        // another collection. None means Scene Collection.
        let target_parent = new_parent.unwrap_or(self.scene_root);

        let target_entity = EntityHandle::Collection(target_parent);

        if !self.contains(target_entity) {
            return Err(format!("collection {} does not exist", target_parent.0));
        }

        if handle == target_entity {
            return Err("entity cannot be parented to itself".to_string());
        }

        if let EntityHandle::Collection(collection) = handle {
            if self.is_collection_descendant_of(target_parent, collection) {
                return Err(format!(
                    "cannot parent collection {} under its descendant {}",
                    collection.0, target_parent.0
                ));
            }
        }

        let old_parent = self.parent(handle);

        if old_parent == Some(target_entity) {
            return Ok(false);
        }

        // Remove from old parent.
        if let Some(EntityHandle::Collection(old_parent)) = old_parent {
            if let Some(SceneEntity::Collection { children, .. }) = self.collection_mut(old_parent)
            {
                children.retain(|&child| child != handle);
            }
        }

        // Add to new parent.
        if let Some(SceneEntity::Collection { children, .. }) = self.collection_mut(target_parent) {
            if !children.contains(&handle) {
                children.push(handle);
            }
        }

        // Update entity's parent.
        let Some(entity) = self.get_mut(handle) else {
            return Err(format!("entity {:?} disappeared", handle));
        };

        match entity {
            SceneEntity::Object { parent, .. } => {
                *parent = Some(target_parent);
            }
            SceneEntity::Collection { parent, .. } => {
                *parent = Some(target_parent);
            }
        }

        self.touch();

        Ok(true)
    }

    fn is_collection_descendant_of(
        &self,
        candidate: CollectionHandle,
        ancestor: CollectionHandle,
    ) -> bool {
        let mut current = match self.collection(candidate) {
            Some(SceneEntity::Collection { parent, .. }) => *parent,
            _ => return false,
        };

        while let Some(parent) = current {
            if parent == ancestor {
                return true;
            }

            current = match self.collection(parent) {
                Some(SceneEntity::Collection { parent, .. }) => *parent,
                _ => None,
            };
        }

        false
    }

    pub fn node_binding(&self, node_id: NodeHandle) -> Option<NodeSceneBinding> {
        self.node_bindings.get(&node_id).copied()
    }

    pub fn object_for_node(&self, node_id: NodeHandle) -> Option<ObjectHandle> {
        self.node_bindings
            .get(&node_id)
            .and_then(|binding| binding.object)
    }

    pub fn collection_for_node(&self, node_id: NodeHandle) -> Option<CollectionHandle> {
        self.node_bindings
            .get(&node_id)
            .and_then(|binding| binding.collection)
    }

    pub fn mesh_for_node(&self, node_id: NodeHandle) -> Option<MeshHandle> {
        self.node_bindings
            .get(&node_id)
            .and_then(|binding| binding.mesh)
    }

    pub fn node_for_object(&self, object: ObjectHandle) -> Option<NodeHandle> {
        match self.object(object)? {
            SceneEntity::Object { owner_node, .. } => *owner_node,
            _ => None,
        }
    }

    pub fn node_for_collection(&self, collection: CollectionHandle) -> Option<NodeHandle> {
        match self.collection(collection)? {
            SceneEntity::Collection { owner_node, .. } => *owner_node,
            _ => None,
        }
    }

    pub fn bind_node_object(
        &mut self,
        node_id: NodeHandle,
        object: ObjectHandle,
    ) -> Result<bool, String> {
        if !self.contains(EntityHandle::Object(object)) {
            return Err(format!("object {} does not exist", object.0));
        }

        let previous_object = self.object_for_node(node_id);

        let object_owner = self.node_for_object(object);

        // Remove this object from another node if necessary.
        if let Some(previous_owner) = object_owner {
            if previous_owner != node_id {
                if let Some(binding) = self.node_bindings.get_mut(&previous_owner) {
                    if binding.object == Some(object) {
                        binding.object = None;

                        if binding.object.is_none()
                            && binding.collection.is_none()
                            && binding.mesh.is_none()
                        {
                            self.node_bindings.remove(&previous_owner);
                        }
                    }
                }
            }
        }

        // Clear the previous object owned by this node.
        if let Some(previous_object) = previous_object {
            if previous_object != object {
                if let Some(SceneEntity::Object { owner_node, .. }) =
                    self.object_mut(previous_object)
                {
                    if *owner_node == Some(node_id) {
                        *owner_node = None;
                    }
                }
            }
        }

        if let Some(SceneEntity::Object { owner_node, .. }) = self.object_mut(object) {
            *owner_node = Some(node_id);
        }

        // let display_mesh = self.display_mesh(object);

        let binding = self.node_bindings.entry(node_id).or_default();

        binding.object = Some(object);
        // binding.mesh = display_mesh;

        let changed = previous_object != Some(object);

        if changed {
            self.revision = self.revision.wrapping_add(1);
        }

        Ok(changed)
    }

    pub fn bind_node_collection(
        &mut self,
        node_id: NodeHandle,
        collection: CollectionHandle,
    ) -> Result<bool, String> {
        if !self.contains(EntityHandle::Collection(collection)) {
            return Err(format!("collection {} does not exist", collection.0));
        }

        let previous_collection = self.collection_for_node(node_id);

        let collection_owner = self.node_for_collection(collection);

        // Remove this collection from another node if necessary.
        if let Some(previous_owner) = collection_owner {
            if previous_owner != node_id {
                if let Some(binding) = self.node_bindings.get_mut(&previous_owner) {
                    if binding.collection == Some(collection) {
                        binding.collection = None;

                        if binding.object.is_none()
                            && binding.collection.is_none()
                            && binding.mesh.is_none()
                        {
                            self.node_bindings.remove(&previous_owner);
                        }
                    }
                }
            }
        }

        if let Some(previous_collection) = previous_collection {
            if previous_collection != collection {
                if let Some(SceneEntity::Collection { owner_node, .. }) =
                    self.collection_mut(previous_collection)
                {
                    if *owner_node == Some(node_id) {
                        *owner_node = None;
                    }
                }
            }
        }

        if let Some(SceneEntity::Collection { owner_node, .. }) = self.collection_mut(collection) {
            *owner_node = Some(node_id);
        }

        self.node_bindings.entry(node_id).or_default().collection = Some(collection);

        let changed = previous_collection != Some(collection);

        if changed {
            self.revision = self.revision.wrapping_add(1);
        }

        Ok(changed)
    }

    pub fn bind_node_mesh(&mut self, node_id: NodeHandle, mesh: MeshHandle) -> bool {
        let binding = self.node_bindings.entry(node_id).or_default();

        if binding.mesh == Some(mesh) {
            return false;
        }

        binding.mesh = Some(mesh);

        self.revision = self.revision.wrapping_add(1);

        true
    }

    pub fn clear_node_binding(&mut self, node_id: NodeHandle) -> Option<NodeSceneBinding> {
        let binding = self.node_bindings.remove(&node_id)?;

        if let Some(object) = binding.object {
            if let Some(SceneEntity::Object { owner_node, .. }) = self.object_mut(object) {
                if *owner_node == Some(node_id) {
                    *owner_node = None;
                }
            }
        }

        if let Some(collection) = binding.collection {
            if let Some(SceneEntity::Collection { owner_node, .. }) =
                self.collection_mut(collection)
            {
                if *owner_node == Some(node_id) {
                    *owner_node = None;
                }
            }
        }

        self.revision = self.revision.wrapping_add(1);

        Some(binding)
    }

    pub fn ensure_object_for_node(
        &mut self,
        node_id: NodeHandle,
        name: impl Into<String>,
    ) -> Result<ObjectHandle, String> {
        if let Some(object) = self.object_for_node(node_id) {
            return Ok(object);
        }

        let object = self.create_object(name);

        self.bind_node_object(node_id, object)?;

        Ok(object)
    }

    pub fn node_for_mesh(&self, mesh: MeshHandle) -> Option<NodeHandle> {
        self.node_bindings
            .iter()
            .find_map(|(&node, binding)| (binding.mesh == Some(mesh)).then_some(node))
    }

    pub fn children(&self, handle: CollectionHandle) -> Option<&[EntityHandle]> {
        match self.collection(handle)? {
            SceneEntity::Collection { children, .. } => Some(children),
            _ => None,
        }
    }

    pub fn child_count(&self, handle: EntityHandle) -> usize {
        match self.get(handle) {
            Some(SceneEntity::Collection { children, .. }) => children.len(),
            _ => 0,
        }
    }

    /// Collection that new objects of `node_id` must be created in.
    pub fn scope_collection_for_node(&self, node_id: u32) -> Option<CollectionHandle> {
        let scope = self.node_scopes.get(&node_id).copied().flatten()?;

        self.scope_bindings
            .get(&scope)
            .map(|binding| binding.collection)
    }

    /// Reconciles collections with the graph's subgraph scopes.
    ///
    /// Objects are only reparented when their node's scope changes, so manual
    /// moves made in the outliner survive recompiles.
    pub fn sync_graph_scopes(
        &mut self,
        scopes: &[GraphScope],
        node_scopes: HashMap<u32, Option<u32>>,
    ) {
        // 1. Create or rename collections.
        for scope in scopes {
            match self.scope_bindings.get(&scope.id).copied() {
                Some(binding) => {
                    self.rename(EntityHandle::Collection(binding.collection), &scope.name);
                }
                None => {
                    let collection = self.create_collection(scope.name.as_str());

                    if let Err(error) = self.bind_node_collection(NodeHandle(scope.id), collection)
                    {
                        web_sys::console::error_1(
                            &format!("scope {} could not be bound: {}", scope.id, error).into(),
                        );
                    }

                    self.scope_bindings.insert(
                        scope.id,
                        ScopeBinding {
                            collection,
                            parent: None,
                        },
                    );
                }
            }
        }

        // 2. Apply scope nesting.
        for scope in scopes {
            let Some(binding) = self.scope_bindings.get(&scope.id).copied() else {
                continue;
            };

            if binding.parent == scope.parent {
                continue;
            }

            let target = scope
                .parent
                .and_then(|parent| self.scope_bindings.get(&parent))
                .map(|parent| parent.collection);

            match self.set_parent(EntityHandle::Collection(binding.collection), target) {
                Ok(_) => {
                    if let Some(entry) = self.scope_bindings.get_mut(&scope.id) {
                        entry.parent = scope.parent;
                    }
                }
                Err(error) => web_sys::console::error_1(
                    &format!("scope {} could not be reparented: {}", scope.id, error).into(),
                ),
            }
        }

        // 3. Move existing objects whose node changed scope.
        for (&node, &scope) in &node_scopes {
            if self.node_scopes.get(&node) == Some(&scope) {
                continue;
            }

            let Some(object) = self.object_for_node(NodeHandle(node)) else {
                continue;
            };

            let target = scope
                .and_then(|id| self.scope_bindings.get(&id))
                .map(|binding| binding.collection);

            if let Err(error) = self.set_parent(EntityHandle::Object(object), target) {
                web_sys::console::error_1(
                    &format!("object of node {} could not be reparented: {}", node, error).into(),
                );
            }
        }

        self.node_scopes = node_scopes;

        // 4. Dissolve collections whose subgraph no longer exists.
        let live: HashSet<u32> = scopes.iter().map(|scope| scope.id).collect();
        let stale: Vec<u32> = self
            .scope_bindings
            .keys()
            .copied()
            .filter(|id| !live.contains(id))
            .collect();

        for id in stale {
            let Some(binding) = self.scope_bindings.remove(&id) else {
                continue;
            };

            if let Err(error) = self.dissolve_collection(binding.collection) {
                web_sys::console::error_1(
                    &format!("scope {} could not be removed: {}", id, error).into(),
                );
            }
        }
    }

    pub fn meshes(&self, handle: ObjectHandle) -> Option<&[MeshHandle]> {
        match self.object(handle)? {
            SceneEntity::Object { meshes, .. } => Some(meshes),
            _ => None,
        }
    }

    pub fn display_mesh(&self, handle: ObjectHandle) -> Option<MeshHandle> {
        match self.object(handle)? {
            SceneEntity::Object { display_mesh, .. } => *display_mesh,
            _ => None,
        }
    }

    pub fn set_display_mesh(
        &mut self,
        handle: ObjectHandle,
        mesh: Option<MeshHandle>,
    ) -> Result<bool, String> {
        // let owner_node = self.node_for_object(handle);

        let changed = {
            let Some(entity) = self.object_mut(handle) else {
                return Err(format!("object {} does not exist", handle.0));
            };

            let SceneEntity::Object {
                meshes,
                display_mesh,
                ..
            } = entity
            else {
                unreachable!();
            };

            if let Some(mesh) = mesh {
                if !meshes.contains(&mesh) {
                    return Err(format!(
                        "mesh {} is not attached to object {}",
                        mesh.0, handle.0
                    ));
                }
            }

            if *display_mesh == mesh {
                false
            } else {
                *display_mesh = mesh;
                true
            }
        };

        // if let Some(node_id) = owner_node {
        //     self.node_bindings.entry(node_id).or_default().mesh = mesh;
        // }

        if changed {
            self.touch();
        }

        Ok(changed)
    }

    pub fn set_meshes(&mut self, handle: ObjectHandle, meshes: Vec<MeshHandle>) -> bool {
        // let owner_node = self.node_for_object(handle);

        let changed = {
            let Some(entity) = self.object_mut(handle) else {
                return false;
            };

            let SceneEntity::Object {
                meshes: current_meshes,
                display_mesh,
                ..
            } = entity
            else {
                unreachable!();
            };

            let changed = *current_meshes != meshes;

            *current_meshes = meshes;

            if display_mesh.is_some_and(|mesh| !current_meshes.contains(&mesh)) {
                *display_mesh = None;
            }

            changed
        };

        // if let Some(node_id) = owner_node {
        //     let display_mesh = self.display_mesh(handle);
        //
        //     self.node_bindings.entry(node_id).or_default().mesh = display_mesh;
        // }

        if changed {
            self.touch();
        }

        changed
    }

    pub fn add_mesh(&mut self, handle: ObjectHandle, mesh: MeshHandle) -> bool {
        let Some(entity) = self.object_mut(handle) else {
            return false;
        };

        let SceneEntity::Object { meshes, .. } = entity else {
            unreachable!();
        };

        if meshes.contains(&mesh) {
            return false;
        }

        meshes.push(mesh);

        self.touch();

        true
    }

    pub fn remove_mesh(&mut self, handle: ObjectHandle, mesh: MeshHandle) -> bool {
        let owner_node = self.node_for_object(handle);

        let removed = {
            let Some(entity) = self.object_mut(handle) else {
                return false;
            };

            let SceneEntity::Object {
                meshes,
                display_mesh,
                ..
            } = entity
            else {
                unreachable!();
            };

            let before = meshes.len();

            meshes.retain(|&current| current != mesh);

            if *display_mesh == Some(mesh) {
                *display_mesh = None;
            }

            meshes.len() != before
        };

        if !removed {
            return false;
        }

        if let Some(node_id) = owner_node {
            let replacement = self.display_mesh(handle);

            if let Some(binding) = self.node_bindings.get_mut(&node_id) {
                if binding.mesh == Some(mesh) {
                    binding.mesh = replacement;
                }
            }
        }

        self.touch();

        true
    }

    pub fn local_matrix(&self, handle: ObjectHandle) -> Option<Mat4> {
        match self.object(handle)? {
            SceneEntity::Object { transform, .. } => Some(transform.to_mat4()),
            _ => None,
        }
    }

    pub fn world_matrix(&self, handle: ObjectHandle) -> Mat4 {
        // Collections currently do not carry transforms, so an object's
        // world transform is its local transform.
        self.local_matrix(handle).unwrap_or(Mat4::IDENTITY)
    }

    pub fn set_transform(&mut self, handle: ObjectHandle, transform: Transform) -> bool {
        let Some(SceneEntity::Object {
            transform: current, ..
        }) = self.object_mut(handle)
        else {
            return false;
        };

        *current = transform;
        self.touch_render();

        true
    }

    pub fn set_transform_components(
        &mut self,
        handle: ObjectHandle,
        translation: Vec3A,
        rotation_euler: Vec3A,
        scale: Vec3A,
    ) -> bool {
        let Some(SceneEntity::Object { transform, .. }) = self.object_mut(handle) else {
            return false;
        };

        transform.set_local(translation, rotation_euler, scale);

        self.touch_render();

        true
    }

    pub fn set_material_index(&mut self, handle: ObjectHandle, material_index: u32) -> bool {
        let Some(SceneEntity::Object {
            material_index: current,
            ..
        }) = self.object_mut(handle)
        else {
            return false;
        };

        if *current != material_index {
            *current = material_index;
            self.touch_render();
        }

        true
    }

    pub fn material_index(&self, handle: ObjectHandle) -> Option<u32> {
        match self.object(handle)? {
            SceneEntity::Object { material_index, .. } => Some(*material_index),
            _ => None,
        }
    }

    pub fn roots_sorted(&self) -> Vec<EntityHandle> {
        let mut roots = Vec::new();

        for (id, entity) in self.entities.iter().enumerate() {
            let Some(entity) = entity else {
                continue;
            };

            let parent = match entity {
                SceneEntity::Object { parent, .. } | SceneEntity::Collection { parent, .. } => {
                    *parent
                }
            };

            if parent.is_none() {
                let id = id as u32;

                match entity {
                    SceneEntity::Object { .. } => {
                        roots.push(EntityHandle::Object(ObjectHandle(id)));
                    }

                    SceneEntity::Collection { .. } => {
                        roots.push(EntityHandle::Collection(CollectionHandle(id)));
                    }
                }
            }
        }

        roots.sort_by_key(|handle| match handle {
            EntityHandle::Collection(handle) => (0_u8, handle.0),
            EntityHandle::Object(handle) => (1_u8, handle.0),
        });

        roots
    }

    pub fn remove(&mut self, handle: EntityHandle) -> bool {
        if handle == EntityHandle::Collection(self.scene_root) {
            // Scene Collection is permanent.
            return false;
        }

        if !self.contains(handle) {
            return false;
        }

        self.remove_recursive(handle);
        self.touch();

        true
    }

    fn remove_recursive(&mut self, handle: EntityHandle) {
        let Some(entity) = self.get(handle).cloned() else {
            return;
        };

        // Remove descendants first.
        if let SceneEntity::Collection { children, .. } = &entity {
            for child in children.clone() {
                self.remove_recursive(child);
            }
        }

        // Detach from parent.
        let parent = match &entity {
            SceneEntity::Object { parent, .. } | SceneEntity::Collection { parent, .. } => *parent,
        };

        if let Some(parent) = parent {
            if let Some(SceneEntity::Collection { children, .. }) = self.collection_mut(parent) {
                children.retain(|&child| child != handle);
            }
        }

        // Clear node ownership if this entity is an output entity.
        let owner_node = match &entity {
            SceneEntity::Object { owner_node, .. } | SceneEntity::Collection { owner_node, .. } => {
                *owner_node
            }
        };

        if let Some(node_id) = owner_node {
            let _ = self.clear_node_binding(node_id);
        }

        let id = match handle {
            EntityHandle::Object(h) => h.0,
            EntityHandle::Collection(h) => h.0,
        };

        if let EntityHandle::Collection(collection) = handle {
            self.scope_bindings
                .retain(|_, binding| binding.collection != collection);
        }

        if let Some(slot) = self.entities.get_mut(id as usize) {
            if slot.take().is_some() {
                self.live_entity_count -= 1;
            }
        }
    }

    /// Removes a collection but keeps its children, moving them to its parent.
    pub fn dissolve_collection(&mut self, handle: CollectionHandle) -> Result<bool, String> {
        if handle == self.scene_root {
            return Err("Scene Collection cannot be dissolved".to_string());
        }

        let Some(SceneEntity::Collection {
            parent, children, ..
        }) = self.collection(handle).cloned()
        else {
            return Ok(false);
        };

        let target = parent.unwrap_or(self.scene_root);

        for child in children {
            self.set_parent(child, Some(target))?;
        }

        Ok(self.remove(EntityHandle::Collection(handle)))
    }

    pub fn build_scene_snapshot(&self, mesh_pool: &MeshPool) -> SceneSnapshot {
        struct Item {
            object_id: u32,
            mesh_id: u32,
            material_index: u32,
            index_count: u32,
            world: [f32; 16],
        }

        let mut items: Vec<Item> = Vec::new();

        for (id, entity) in self.entities.iter().enumerate() {
            let Some(entity) = entity else {
                continue;
            };

            let handle = EntityHandle::Object(ObjectHandle(id as u32));

            let EntityHandle::Object(object_handle) = handle else {
                continue;
            };
            let SceneEntity::Object {
                material_index,
                display_mesh,
                ..
            } = entity
            else {
                continue;
            };
            let Some(mesh_handle) = *display_mesh else {
                continue;
            };

            if !self.effectively_visible(EntityHandle::Object(object_handle)) {
                continue;
            }

            let Some(mesh) = mesh_pool.get(mesh_handle) else {
                continue;
            };

            items.push(Item {
                object_id: object_handle.0,
                mesh_id: mesh_handle.0,
                material_index: *material_index,
                index_count: mesh.indices().len() as u32,
                world: self.world_matrix(object_handle).to_cols_array(),
            });
        }

        items.sort_unstable_by_key(|i| (i.mesh_id, i.object_id));

        let mut objects = Vec::with_capacity(items.len());
        let mut transforms = Vec::with_capacity(items.len());
        let mut batches: Vec<MeshBatchRecord> = Vec::new();

        for item in items {
            let object_index = objects.len() as u32;
            let transform_index = transforms.len() as u32;

            transforms.push(item.world);
            objects.push(SceneObjectRecord {
                object_id: item.object_id,
                mesh_id: item.mesh_id,
                transform_index,
                material_index: item.material_index,
            });

            match batches.last_mut() {
                Some(b) if b.mesh_id == item.mesh_id => b.instance_count += 1,
                _ => batches.push(MeshBatchRecord {
                    mesh_id: item.mesh_id,
                    first_instance: object_index,
                    instance_count: 1,
                    index_count: item.index_count,
                    first_index: 0,
                    base_vertex: 0,
                    _pad0: 0,
                }),
            }
        }

        SceneSnapshot {
            objects,
            transforms,
            batches,
        }
    }

    // -------------------------------------------------------------------------
    // Outliner
    // -------------------------------------------------------------------------

    pub fn outliner_nodes(&self) -> Vec<SceneOutlinerNode> {
        let mut nodes = Vec::with_capacity(self.len());

        // Build a deterministic reverse mesh -> node lookup once.
        //
        // node_for_mesh() remains available as a direct query, but repeatedly
        // calling it once per mesh would turn the snapshot into unnecessary
        // O(nodes * meshes) work.
        let mut mesh_owners: HashMap<MeshHandle, NodeHandle> =
            HashMap::with_capacity(self.node_bindings.len());

        for (&node_id, binding) in &self.node_bindings {
            if let Some(mesh) = binding.mesh {
                mesh_owners
                    .entry(mesh)
                    .and_modify(|existing| {
                        if node_id.0 < existing.0 {
                            *existing = node_id;
                        }
                    })
                    .or_insert(node_id);
            }
        }

        for root in self.roots_sorted() {
            self.push_outliner_rows(root, 0, None, None, None, true, &mesh_owners, &mut nodes);
        }

        nodes
    }

    fn push_outliner_rows(
        &self,
        handle: EntityHandle,
        depth: u32,
        parent_key: Option<String>,
        parent_kind: Option<SceneOutlinerKind>,
        parent_id: Option<u32>,
        parent_effective_visible: bool,
        mesh_owners: &HashMap<MeshHandle, NodeHandle>,
        out: &mut Vec<SceneOutlinerNode>,
    ) {
        match (handle, self.get(handle)) {
            (
                EntityHandle::Collection(id),
                Some(SceneEntity::Collection {
                    name,
                    visible,
                    owner_node,
                    ..
                }),
            ) => {
                let key = format!("c{}", id.0);

                let effective_visible = parent_effective_visible && *visible;

                let child_count = self.child_count(handle);

                out.push(SceneOutlinerNode {
                    key: key.clone(),
                    kind: SceneOutlinerKind::Collection,
                    id: id.0,
                    parent_key,
                    parent_kind,
                    parent_id,
                    depth,
                    name: name.clone(),
                    visible: *visible,
                    effective_visible,
                    active: false,
                    child_count: child_count as u32,
                    owner_node_id: owner_node.map(|node| node.0),
                    is_root: id == self.scene_root,
                });

                let mut children = self.children(id).unwrap_or(&[]).to_vec();

                // Collections first, objects second.
                children.sort_by_key(|child| matches!(child, EntityHandle::Object(_)));

                for child in children {
                    match child {
                        EntityHandle::Collection(child_id) => {
                            self.push_outliner_rows(
                                child,
                                depth + 1,
                                Some(key.clone()),
                                Some(SceneOutlinerKind::Collection),
                                Some(id.0),
                                effective_visible,
                                mesh_owners,
                                out,
                            );
                        }

                        EntityHandle::Object(child_id) => {
                            self.push_outliner_rows(
                                EntityHandle::Object(child_id),
                                depth + 1,
                                Some(key.clone()),
                                Some(SceneOutlinerKind::Collection),
                                Some(id.0),
                                effective_visible,
                                mesh_owners,
                                out,
                            );
                        }
                    }
                }
            }

            (
                EntityHandle::Object(id),
                Some(SceneEntity::Object {
                    name,
                    visible,
                    meshes,
                    display_mesh,
                    owner_node,
                    ..
                }),
            ) => {
                let key = format!("o{}", id.0);

                let effective_visible = parent_effective_visible && *visible;

                out.push(SceneOutlinerNode {
                    key: key.clone(),
                    kind: SceneOutlinerKind::Object,
                    id: id.0,
                    parent_key,
                    parent_kind,
                    parent_id,
                    depth,
                    name: name.clone(),
                    visible: *visible,
                    effective_visible,
                    active: false,
                    child_count: meshes.len() as u32,
                    owner_node_id: owner_node.map(|node| node.0),
                    is_root: false,
                });

                for &mesh in meshes {
                    let mesh_key = format!("o{}/m{}", id.0, mesh.0);

                    out.push(SceneOutlinerNode {
                        key: mesh_key,
                        kind: SceneOutlinerKind::Mesh,
                        id: mesh.0,
                        parent_key: Some(key.clone()),
                        parent_kind: Some(SceneOutlinerKind::Object),
                        parent_id: Some(id.0),
                        depth: depth + 1,
                        name: name.clone(),
                        visible: *visible,
                        effective_visible,
                        active: *display_mesh == Some(mesh),
                        child_count: 0,
                        owner_node_id: mesh_owners.get(&mesh).map(|node| node.0),
                        is_root: false,
                    });
                }
            }

            _ => {}
        }
    }
}

impl Default for SceneEntityPool {
    fn default() -> Self {
        Self::new()
    }
}

#[repr(C)]
#[derive(Clone, Copy, Pod, Zeroable, Debug, Serialize, Deserialize)]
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
#[derive(Clone, Copy, Pod, Zeroable, Debug, Serialize, Deserialize)]
pub struct SceneObjectRecord {
    pub object_id: u32,
    pub mesh_id: u32,
    pub transform_index: u32,
    pub material_index: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SceneSnapshot {
    pub objects: Vec<SceneObjectRecord>,
    pub transforms: Vec<[f32; 16]>,
    pub batches: Vec<MeshBatchRecord>,
}

#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum SceneOutlinerKind {
    Collection,
    Object,
    Mesh,
}

/// One row of the flattened (pre-order) scene tree sent to the UI.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SceneOutlinerNode {
    pub key: String,

    pub kind: SceneOutlinerKind,
    pub id: u32,

    pub parent_key: Option<String>,
    pub parent_kind: Option<SceneOutlinerKind>,
    pub parent_id: Option<u32>,

    pub depth: u32,

    pub name: String,

    /// Local visibility property.
    pub visible: bool,

    /// Visibility after all collection/object ancestors are considered.
    pub effective_visible: bool,

    /// Mesh rows only: currently displayed mesh.
    pub active: bool,

    pub child_count: u32,

    /// Graph node that owns this scene resource, when applicable.
    pub owner_node_id: Option<u32>,

    /// True only for the permanent Scene Collection.
    pub is_root: bool,
}
