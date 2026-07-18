use crate::core::error::ArtemisError;
use crate::core::nodes::types::{CategoryDef, NodeMetadata};
use crate::core::registry::CORE_REGISTRY;
use crate::core::runtime::executor::handler::OpFrame;
use crate::core::runtime::graph::compiler::pack_node_port;
use crate::core::runtime::types::{ExecutionResources, ExecutionRuntimeState, Tape};
use crate::core::schema::{
    CategorySchema, DomainSchema, LoweringSchema, NodeSchema, NodeSignatureSchema, PortSchema,
    data_type_schema, default_value_schema,
};
use artemis_plugin_api::{
    CategoryId, MeshAllocator, MeshHandle, NodeDeclaration, NodeEvalContext, NodeId, NodeState,
    ObjectAllocator, ObjectHandle, Plugin, PluginContext, PortDataType, PortDeclaration,
    PortRuntimeValue, registration::PluginRegistrar,
};
use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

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

struct RuntimeNodeState {
    runtime: Rc<RefCell<ExecutionRuntimeState>>,
    node_id: u32,
}

impl NodeState for RuntimeNodeState {
    fn get(&self, key: &str) -> Option<Vec<u8>> {
        self.runtime.borrow().node_state_get(self.node_id, key)
    }

    fn set(&mut self, key: &str, value: Vec<u8>) {
        self.runtime
            .borrow_mut()
            .node_state_set(self.node_id, key.to_string(), value);
    }

    fn revision(&self) -> u64 {
        self.runtime.borrow().node_state_revision(self.node_id)
    }
}

struct CoreMeshAllocator<'a> {
    resources: &'a mut ExecutionResources,
}

struct CoreObjectAllocator {
    runtime: Rc<RefCell<ExecutionRuntimeState>>,
    node_id: u32,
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

            mesh.replace_geometry(positions, normals, uvs, indices, face_counts);
            // mesh.rebuild_derived();
        }

        handle
    }

    fn free_mesh(&mut self, handle: MeshHandle) {
        self.resources.mesh_pool_mut().delete(handle);
    }
}

impl ObjectAllocator for CoreObjectAllocator {
    fn alloc_object(&mut self, mesh: MeshHandle) -> ObjectHandle {
        let mut rt = self.runtime.borrow_mut();
        let handle = rt.ensure_object_handle_for_node(self.node_id);
        rt.set_display_mesh_for_object(handle, mesh);
        rt.set_current_object_handle(Some(handle));
        handle
    }

    fn set_object_mesh(&mut self, object: ObjectHandle, mesh: MeshHandle) {
        let mut rt = self.runtime.borrow_mut();
        rt.set_display_mesh_for_object(object, mesh);
        rt.set_current_object_handle(Some(object));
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
                // Collision guard
                if let Some(&existing_idx) = registry.opcode_map.get(&absolute_opcode) {
                    let existing_id = registry.plugins[existing_idx].instance.manifest().id;
                    return Err(ArtemisError::OpcodeCollision(
                        absolute_opcode,
                        manifest.id,
                        existing_id,
                    ));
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

    pub fn eval_runtime<'a, 'ctx>(
        &self,
        opcode: u32,
        op_idx: usize,
        tape: &Tape,
        frame: &mut OpFrame<'a, 'ctx>,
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
                    let value = i32::try_from(raw).unwrap_or(0);
                    PortRuntimeValue::Int(value)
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
                PortDataType::Mesh | PortDataType::Object => {
                    let reg = tape.inputs.get(slot).copied().unwrap_or_default() as usize;
                    frame.read_value(reg).unwrap_or(PortRuntimeValue::Null)
                }
                PortDataType::String | PortDataType::File => {
                    let byte_offset = tape.inputs.get(slot).copied().unwrap_or(0) as usize;
                    let len = tape.inputs.get(slot + 1).copied().unwrap_or(0) as usize;
                    let bytes = tape
                        .constants
                        .get(byte_offset..byte_offset.saturating_add(len));
                    let s = bytes
                        .and_then(|b| std::str::from_utf8(b).ok())
                        .unwrap_or("")
                        .to_string();
                    PortRuntimeValue::String(s)
                }
                PortDataType::Selection => PortRuntimeValue::Null,
            };

            inputs.push(value);
        }

        let runtime = frame.runtime_handle();

        let mut mesh_allocator = CoreMeshAllocator {
            resources: frame.resources_mut(),
        };

        let mut object_allocator = CoreObjectAllocator {
            runtime: runtime.clone(),
            node_id,
        };

        let mut node_state = RuntimeNodeState { runtime, node_id };
        let mut handle_counter = 0_u64;

        let mut eval_ctx = NodeEvalContext {
            mesh_allocator: &mut mesh_allocator,
            object_allocator: &mut object_allocator,
            node_state: &mut node_state,
            plugin_id: rp.plugin_id,
            handle_counter: &mut handle_counter,
        };

        let outputs =
            (decl.eval_fn)(&inputs, &mut eval_ctx).map_err(|source| ArtemisError::NodeEval {
                opcode,
                plugin: rp.instance.manifest().id,
                source,
            })?;

        let object_handle = frame.runtime_mut().ensure_object_handle_for_node(node_id);

        let out_base = tape.output_base[op_idx] as usize;
        for (ordinal, value) in outputs.into_iter().enumerate() {
            let reg = tape.outputs[out_base + ordinal] as usize;

            match &value {
                PortRuntimeValue::Mesh(mesh_handle) => {
                    frame
                        .runtime_mut()
                        .set_display_mesh_for_object(object_handle, *mesh_handle);

                    if let Some(mesh) = frame.resources().mesh_pool().get(*mesh_handle).cloned() {
                        if let Some(gpu) = frame.ctx_mut().gpu.as_mut() {
                            gpu.set_mesh_to_object(*mesh_handle, object_handle);
                            let _ = gpu.upload_cpu_mesh(*mesh_handle, &mesh);
                        }
                    }
                }

                PortRuntimeValue::Object(object_handle) => {
                    let mesh_handle = frame.runtime().display_mesh_for_object(*object_handle);

                    if let Some(mesh_handle) = mesh_handle {
                        if let Some(mesh) = frame.resources().mesh_pool().get(mesh_handle).cloned()
                        {
                            if let Some(gpu) = frame.ctx_mut().gpu.as_mut() {
                                gpu.set_mesh_to_object(mesh_handle, *object_handle);
                                let _ = gpu.upload_cpu_mesh(mesh_handle, &mesh);
                            }
                        }
                    }
                }

                _ => {}
            }

            frame.write_value(reg, value);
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
}
