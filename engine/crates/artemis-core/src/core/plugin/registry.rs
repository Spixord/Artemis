use crate::core::error::ArtemisError;
use crate::core::nodes::types::{CategoryDef, NodeMetadata};
use crate::core::registry::CORE_REGISTRY;
use crate::core::resources::scene_object::SceneEntityPool;
use crate::core::runtime::executor::handler::OpFrame;
use crate::core::runtime::graph::compiler::pack_node_port;
use crate::core::runtime::types::{ExecutionResources, Tape};
use crate::core::schema::{
    CategorySchema, DomainSchema, LoweringSchema, NodeSchema, NodeSignatureSchema, PortSchema,
    data_type_schema, default_value_schema,
};
use artemis_plugin_api::{
    CategoryId, CollectionHandle, EntityHandle, MeshAllocator, MeshHandle, NodeDeclaration,
    NodeEvalContext, NodeHandle, NodeId, NodeState, ObjectHandle, Plugin, PluginContext,
    PluginError, PluginResult, PortDataType, PortDeclaration, PortRuntimeValue, SceneAllocator,
    registration::PluginRegistrar,
};
use std::collections::HashMap;

const CORE_OPCODE_RANGE_END: u32 = 1000;
const OPCODES_PER_PLUGIN: u32 = 512; // max 512 node types per plugin
const HANDLE_TYPES_PER_PLUGIN: u32 = 64;

pub struct RegisteredPlugin {
    pub instance: Box<dyn Plugin>,
    pub plugin_id: u32,
    pub nodes: HashMap<u32, NodeDeclaration>,
}

pub struct PluginRegistry {
    plugins: Vec<RegisteredPlugin>,
    opcode_map: HashMap<u32, usize>,
}

struct RuntimeNodeState<'a> {
    node_state: &'a mut HashMap<u32, HashMap<String, Vec<u8>>>,
    node_state_revision: &'a mut HashMap<u32, u64>,
    node_id: u32,
}

impl<'a> RuntimeNodeState<'a> {
    fn new(
        node_state: &'a mut HashMap<u32, HashMap<String, Vec<u8>>>,
        node_state_revision: &'a mut HashMap<u32, u64>,
        node_id: u32,
    ) -> Self {
        Self {
            node_state,
            node_state_revision,
            node_id,
        }
    }
}

impl NodeState for RuntimeNodeState<'_> {
    fn get(&self, key: &str) -> Option<Vec<u8>> {
        self.node_state
            .get(&self.node_id)
            .and_then(|state| state.get(key).cloned())
    }

    fn set(&mut self, key: &str, value: Vec<u8>) {
        self.node_state
            .entry(self.node_id)
            .or_default()
            .insert(key.to_owned(), value);

        *self.node_state_revision.entry(self.node_id).or_insert(0) += 1;
    }

    fn revision(&self) -> u64 {
        self.node_state_revision
            .get(&self.node_id)
            .copied()
            .unwrap_or(0)
    }
}

struct CoreMeshAllocator<'a> {
    resources: &'a mut ExecutionResources,
}

struct CoreSceneAllocator<'a> {
    scene: &'a mut SceneEntityPool,
    node_id: u32,
}

impl<'a> CoreSceneAllocator<'a> {
    fn new(scene: &'a mut SceneEntityPool, node_id: u32) -> Self {
        Self { scene, node_id }
    }

    /// Entities created without an explicit parent go into the node's scope collection.
    fn resolve_parent(&self, parent: Option<CollectionHandle>) -> Option<CollectionHandle> {
        parent.or_else(|| self.scene.scope_collection_for_node(self.node_id))
    }
}

impl<'a> MeshAllocator for CoreMeshAllocator<'a> {
    fn alloc_mesh(&mut self, vertices: Vec<[f32; 3]>, indices: Vec<u32>) -> MeshHandle {
        let handle = self
            .resources
            .mesh_pool_mut()
            .insert(crate::core::resources::mesh::Mesh::new());

        if let Some(mesh) = self.resources.mesh_pool_mut().get_mut(handle) {
            let positions = vertices
                .into_iter()
                .map(|v| glam::Vec3A::new(v[0], v[1], v[2]))
                .collect::<Vec<_>>();

            let normals = vec![glam::Vec3A::ZERO; positions.len()];
            let uvs = vec![glam::Vec2::ZERO; positions.len()];

            let face_counts = if indices.len() % 3 == 0 {
                vec![3; indices.len() / 3]
            } else {
                vec![indices.len() as u32]
            };

            mesh.set_geometry(positions, normals, uvs, indices, face_counts);
        }

        handle
    }

    fn free_mesh(&mut self, handle: MeshHandle) {
        self.resources.mesh_pool_mut().delete(handle);
    }
}

impl<'a> SceneAllocator for CoreSceneAllocator<'a> {
    fn alloc_collection(
        &mut self,
        name: &str,
        parent: Option<CollectionHandle>,
    ) -> CollectionHandle {
        let parent = self.resolve_parent(parent);

        self.scene.create_collection_in(name.to_string(), parent)
    }

    fn alloc_object(&mut self, name: &str, parent: Option<CollectionHandle>) -> ObjectHandle {
        let parent = self.resolve_parent(parent);

        self.scene.create_object_in(name.to_string(), parent)
    }

    fn current_object(&self) -> Option<ObjectHandle> {
        self.scene.object_for_node(NodeHandle(self.node_id))
    }

    fn set_object_mesh(&mut self, object: ObjectHandle, mesh: MeshHandle) {
        self.scene.set_meshes(object, vec![mesh]);

        self.scene
            .set_display_mesh(object, Some(mesh))
            .expect("set_object_mesh requires an attached mesh");
    }

    fn set_object_transform(
        &mut self,
        object: ObjectHandle,
        translation: [f32; 3],
        rotation_xyzw: [f32; 4],
        scale: [f32; 3],
    ) {
        let transform = crate::core::resources::scene_object::Transform {
            translation: glam::Vec3A::from_array(translation),
            rotation: glam::Quat::from_xyzw(
                rotation_xyzw[0],
                rotation_xyzw[1],
                rotation_xyzw[2],
                rotation_xyzw[3],
            ),
            scale: glam::Vec3A::from_array(scale),
        };

        self.scene.set_transform(object, transform);
    }

    fn set_visible(&mut self, entity: EntityHandle, visible: bool) {
        self.scene.set_visible(entity, visible);
    }
}

impl PluginRegistry {
    pub fn initialize(
        event_bus: &'static dyn artemis_plugin_api::EventBus,
    ) -> Result<Self, ArtemisError> {
        let mut registry = PluginRegistry {
            plugins: Vec::new(),
            opcode_map: HashMap::new(),
        };

        for (idx, registrar) in inventory::iter::<PluginRegistrar>().enumerate() {
            let plugin_id = idx as u32;
            let opcode_base = CORE_OPCODE_RANGE_END + (idx as u32) * OPCODES_PER_PLUGIN;
            let handle_type_base = (idx as u32) * HANDLE_TYPES_PER_PLUGIN;

            let ctx = PluginContext {
                plugin_id,
                opcode_base,
                handle_type_base,
                event_bus,
                _opaque: (),
            };

            let mut instance = (registrar.factory)();
            let manifest = instance.manifest();

            instance
                .on_register(ctx)
                .map_err(|source| ArtemisError::PluginRegistration {
                    id: manifest.id,
                    source,
                })?;

            let declarations = instance.node_declarations();
            let mut nodes = HashMap::new();

            for (node_idx, decl) in declarations.into_iter().enumerate() {
                let absolute_opcode = opcode_base + node_idx as u32;

                if let Some(&existing_idx) = registry.opcode_map.get(&absolute_opcode) {
                    let existing_id = registry.plugins[existing_idx].instance.manifest().id;

                    return Err(ArtemisError::OpcodeCollision {
                        opcode: absolute_opcode,
                        plugin_a: manifest.id,
                        plugin_b: existing_id,
                    });
                }

                registry.opcode_map.insert(absolute_opcode, idx);

                nodes.insert(absolute_opcode, decl);
            }

            registry.plugins.push(RegisteredPlugin {
                instance,
                plugin_id,
                nodes,
            });

            web_sys::console::log_1(
                &format!("Registered plugin '{:?}' (id={:?})", manifest.id, plugin_id,).into(),
            );
        }

        Ok(registry)
    }

    pub fn inject_into_schema(&self, domains: &mut Vec<DomainSchema>) {
        fn plugin_port_schema(port: &PortDeclaration) -> PortSchema {
            PortSchema {
                name: port.name,
                data_type: data_type_schema(&port.data_type),
                default: port.default_value.as_ref().map(default_value_schema),
                widget: None,
                options: None,
                attributes: None,
            }
        }

        let mut next_category_id = domains
            .iter()
            .flat_map(|d| d.categories.iter().map(|c| c.category.id.0))
            .max()
            .unwrap_or(0)
            + 1;

        for rp in &self.plugins {
            for (&opcode, decl) in &rp.nodes {
                let Some(&domain_id) = CORE_REGISTRY.domain_labels.get(decl.domain) else {
                    continue;
                };

                let Some(domain_schema) = domains.iter_mut().find(|d| d.domain.id == domain_id)
                else {
                    continue;
                };

                let category_id = if let Some(existing) = domain_schema
                    .categories
                    .iter()
                    .find(|c| c.category.name == decl.category)
                {
                    existing.category.id
                } else {
                    let id = CategoryId(next_category_id);
                    next_category_id += 1;

                    domain_schema.categories.push(CategorySchema {
                        category: CategoryDef {
                            id,
                            domain: domain_id,
                            parents: vec![],
                            name: decl.category,
                            description: decl.category,
                        },
                        nodes: Vec::new(),
                    });

                    id
                };

                let category = domain_schema
                    .categories
                    .iter_mut()
                    .find(|c| c.category.id == category_id)
                    .unwrap();

                category.nodes.push(NodeSchema {
                    id: NodeId(opcode),
                    metadata: NodeMetadata {
                        label: decl.display_name,
                        description: decl.display_name,
                        category: category_id,
                        visible: Some(true),
                    },
                    signature: NodeSignatureSchema {
                        inputs: decl.inputs.iter().map(plugin_port_schema).collect(),
                        outputs: decl.outputs.iter().map(plugin_port_schema).collect(),
                    },
                    lowering: vec![LoweringSchema {
                        op: opcode,
                        inputs: (0..decl.inputs.len() as u32).collect(),
                        outputs: (0..decl.outputs.len() as u32).collect(),
                    }],
                });
            }
        }

        for domain in domains.iter_mut() {
            domain.categories.sort_by_key(|c| c.category.id.0);
            for cat in &mut domain.categories {
                cat.nodes.sort_by_key(|n| n.id.0);
            }
        }
    }

    pub fn eval_runtime(
        &self,
        opcode: u32,
        op_idx: usize,
        tape: &Tape,
        frame: &mut OpFrame<'_>,
    ) -> Result<(), ArtemisError> {
        let plugin_idx = self
            .opcode_map
            .get(&opcode)
            .copied()
            .ok_or(ArtemisError::UnknownOpcode(opcode))?;

        let rp = &self.plugins[plugin_idx];
        let decl = rp
            .nodes
            .get(&opcode)
            .ok_or(ArtemisError::UnknownOpcode(opcode))?;

        let node_id = tape.op_node_owner[op_idx];

        let node_handle = NodeHandle(node_id);

        // Resolve plugin inputs.
        let mut inputs = Vec::with_capacity(decl.inputs.len());

        for (port_idx, port) in decl.inputs.iter().enumerate() {
            let slot = *tape
                .input_slots
                .get(&pack_node_port(node_id, port_idx as u32))
                .ok_or(ArtemisError::UnknownOpcode(opcode))? as usize;

            let value = match port.data_type {
                PortDataType::Bool => {
                    PortRuntimeValue::Bool(tape.inputs.get(slot).copied().unwrap_or(0) != 0)
                }

                PortDataType::Int => {
                    let raw = tape.inputs.get(slot).copied().unwrap_or(0);

                    PortRuntimeValue::Int(i32::try_from(raw).unwrap_or(0))
                }

                PortDataType::Float => {
                    let bits = tape.inputs.get(slot).copied().unwrap_or(0);

                    PortRuntimeValue::Float(f32::from_bits(bits))
                }

                PortDataType::Vec3 => {
                    let x = f32::from_bits(tape.inputs.get(slot).copied().unwrap_or(0));

                    let y = f32::from_bits(tape.inputs.get(slot + 1).copied().unwrap_or(0));

                    let z = f32::from_bits(tape.inputs.get(slot + 2).copied().unwrap_or(0));

                    PortRuntimeValue::Vec3([x, y, z])
                }

                PortDataType::Mesh | PortDataType::Object | PortDataType::Collection => {
                    let reg = tape.inputs.get(slot).copied().unwrap_or(u32::MAX) as usize;

                    frame.read_value(reg).unwrap_or(PortRuntimeValue::Null)
                }

                PortDataType::String | PortDataType::File => {
                    /*
                     * Connected String/File input:
                     *   slot = source register
                     *
                     * Inline String/File input:
                     *   slot     = constant byte offset
                     *   slot + 1 = byte length
                     */
                    let next_slot = if port_idx + 1 < decl.inputs.len() {
                        tape.input_slots
                            .get(&pack_node_port(node_id, (port_idx + 1) as u32))
                            .copied()
                            .unwrap_or(0) as usize
                    } else {
                        tape.input_base
                            .get(op_idx + 1)
                            .copied()
                            .map(|v| v as usize)
                            .unwrap_or(tape.inputs.len())
                    };

                    if next_slot == slot + 1 {
                        let reg = tape.inputs.get(slot).copied().unwrap_or(u32::MAX) as usize;

                        frame.read_value(reg).unwrap_or(PortRuntimeValue::Null)
                    } else {
                        let byte_offset = tape.inputs.get(slot).copied().unwrap_or(0) as usize;

                        let len = tape.inputs.get(slot + 1).copied().unwrap_or(0) as usize;

                        let bytes = tape
                            .constants
                            .get(byte_offset..byte_offset.saturating_add(len));

                        let value = bytes
                            .and_then(|bytes| std::str::from_utf8(bytes).ok())
                            .unwrap_or("")
                            .to_string();

                        PortRuntimeValue::String(value)
                    }
                }

                PortDataType::Selection => PortRuntimeValue::Null,
            };

            inputs.push(value);
        }

        // Evaluate the plugin with disjoint mutable access to resources
        // and the runtime's scene/node-state storage.
        let outputs = {
            let (resources, runtime) = frame.resources_and_runtime_mut();

            let mut mesh_allocator = CoreMeshAllocator { resources };

            let (scene, node_state_storage, node_state_revision) = runtime.split_plugin_state_mut();

            let mut scene_allocator = CoreSceneAllocator::new(scene, node_id);

            let mut node_state =
                RuntimeNodeState::new(node_state_storage, node_state_revision, node_id);

            let mut handle_counter = 0_u64;

            let mut eval_ctx = NodeEvalContext {
                mesh_allocator: &mut mesh_allocator,
                scene_allocator: &mut scene_allocator,
                node_state: &mut node_state,
                plugin_id: rp.plugin_id,
                handle_counter: &mut handle_counter,
            };

            (decl.eval_fn)(&inputs, &mut eval_ctx).map_err(|source| ArtemisError::NodeEval {
                opcode,
                node_id,
                plugin: rp.instance.manifest().id,
                source,
            })?
        };

        // Plugin evaluation's mutable borrows have ended.
        // Validate and bind outputs using the frame's direct accessors.
        let out_base = tape.output_base[op_idx] as usize;

        for (ordinal, value) in outputs.into_iter().enumerate() {
            let Some(&reg) = tape.outputs.get(out_base + ordinal) else {
                return Err(ArtemisError::PluginInvalidOutput {
                    opcode,
                    node_id,
                    plugin: rp.instance.manifest().id,
                    detail: format!("plugin produced unexpected output {}", ordinal),
                });
            };

            match &value {
                PortRuntimeValue::Mesh(mesh_handle) => {
                    if !frame.resources().mesh_pool().contains(*mesh_handle) {
                        return Err(ArtemisError::PluginInvalidOutput {
                            opcode,
                            node_id,
                            plugin: rp.instance.manifest().id,
                            detail: format!("invalid mesh handle {}", mesh_handle.0),
                        });
                    }

                    let scene = frame.runtime_mut().scene_entities_mut();

                    scene.bind_node_mesh(node_handle, *mesh_handle);

                    // Geometry nodes returning a raw Mesh still need a scene object.
                    if decl.domain == "Geometry" {
                        let object = scene
                            .ensure_object_for_node(node_handle, decl.display_name)
                            .map_err(|message| ArtemisError::NodeEval {
                                opcode,
                                node_id,
                                plugin: rp.instance.manifest().id,
                                source: PluginError::Internal(message),
                            })?;

                        scene.add_mesh(object, *mesh_handle);

                        scene
                            .set_display_mesh(object, Some(*mesh_handle))
                            .map_err(|message| ArtemisError::NodeEval {
                                opcode,
                                node_id,
                                plugin: rp.instance.manifest().id,
                                source: PluginError::Internal(message),
                            })?;
                    }
                }

                PortRuntimeValue::Object(object_handle) => {
                    if !frame
                        .runtime()
                        .scene_entities()
                        .contains(EntityHandle::Object(*object_handle))
                    {
                        return Err(ArtemisError::PluginInvalidOutput {
                            opcode,
                            node_id,
                            plugin: rp.instance.manifest().id,
                            detail: format!("invalid object handle {}", object_handle.0),
                        });
                    }

                    let scene = frame.runtime_mut().scene_entities_mut();

                    scene
                        .bind_node_object(node_handle, *object_handle)
                        .map_err(|message| ArtemisError::NodeEval {
                            opcode,
                            node_id,
                            plugin: rp.instance.manifest().id,
                            source: PluginError::Internal(message),
                        })?;

                    if let Some(mesh) = scene.display_mesh(*object_handle) {
                        scene.bind_node_mesh(node_handle, mesh);
                    }
                }

                PortRuntimeValue::Collection(collection_handle) => {
                    if !frame
                        .runtime()
                        .scene_entities()
                        .contains(EntityHandle::Collection(*collection_handle))
                    {
                        return Err(ArtemisError::PluginInvalidOutput {
                            opcode,
                            node_id,
                            plugin: rp.instance.manifest().id,
                            detail: format!("invalid collection handle {}", collection_handle.0),
                        });
                    }

                    frame
                        .runtime_mut()
                        .scene_entities_mut()
                        .bind_node_collection(node_handle, *collection_handle)
                        .map_err(|message| ArtemisError::NodeEval {
                            opcode,
                            node_id,
                            plugin: rp.instance.manifest().id,
                            source: PluginError::Internal(message),
                        })?;
                }

                _ => {}
            }

            frame.write_value(reg as usize, value);
        }

        Ok(())
    }

    pub fn get_node_declaration(&self, opcode: u32) -> Option<(u32, &NodeDeclaration)> {
        let plugin_idx = *self.opcode_map.get(&opcode)?;
        let rp = self.plugins.get(plugin_idx)?;
        let decl = rp.nodes.get(&opcode)?;
        Some((rp.plugin_id, decl))
    }

    pub fn is_plugin_opcode(&self, opcode: u32) -> bool {
        self.opcode_map.contains_key(&opcode)
    }

    /// Dispatches a command to the plugin with the given manifest id.
    pub fn handle_command(
        &mut self,
        plugin_id: &str,
        command: &str,
        payload: &[u8],
    ) -> PluginResult<Vec<u8>> {
        let plugin = self
            .plugins
            .iter_mut()
            .find(|plugin| plugin.instance.manifest().id == plugin_id)
            .ok_or_else(|| PluginError::ResourceNotFound(format!("plugin {plugin_id}")))?;

        plugin.instance.handle_command(command, payload)
    }
}
