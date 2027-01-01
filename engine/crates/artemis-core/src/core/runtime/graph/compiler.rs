//! Lowers a [`Graph`] into an executable [`Tape`].
//!
//! Single pass over `graph.nodes`, in the order supplied. Upstream nodes must
//! precede downstream nodes: a connection resolves only if its source node
//! already allocated an output register. No sorting or validation is done here.

use crate::core::nodes::types::{GeometryRequirements, NodeDef};
use crate::core::plugin::registry::PluginRegistry;
use crate::core::registry::CORE_REGISTRY;
use crate::core::runtime::graph::error::CompilerError;
use crate::core::runtime::graph::types::{Graph, NodeInstance};
use crate::core::runtime::types::{
    InputBindingKind, NodeFingerprintInputKind, NodeInfo, NodeInputFingerprint, PatchEntry,
    PatchMap, Tape,
};
use artemis_plugin_api::{NodeDeclaration, PortDataType, PortDefaultValue};
use serde_json::Value as JValue;
use std::collections::{BTreeMap, HashMap};

#[derive(Debug, Default, Clone, Copy)]
pub struct Compiler;

/// Result of a compilation.
pub struct CompileOutput {
    /// The executable program.
    pub tape: Tape,
    /// Locations of inline input values, so they can be edited without recompiling.
    pub patch_map: PatchMap,
}

impl Compiler {
    pub fn new() -> Self {
        Self
    }

    /// Compiles `graph` into a fresh [`Tape`] and [`PatchMap`].
    ///
    /// Core definitions take precedence over plugin declarations with the same id.
    ///
    /// # Errors
    /// [`CompilerError::UnknownNode`] if a node's definition is in neither registry.
    pub fn compile(
        graph: &Graph,
        plugin_registry: Option<&PluginRegistry>,
    ) -> Result<CompileOutput, CompilerError> {
        CompileBuilder::new(graph, plugin_registry).compile()
    }
}

/// Single-use state for one compilation. Consumed by [`CompileBuilder::compile`].
pub struct CompileBuilder<'a> {
    graph: &'a Graph,
    plugin_registry: Option<&'a PluginRegistry>,

    tape: Tape,
    patch_map: PatchMap,

    /// `(to_node, to_port) -> (from_node, from_port)`; keyed by destination for O(1) input lookup.
    connection_map: HashMap<(u32, u32), (u32, u32)>,
    /// `(node, output port) -> register`. Filled as nodes are compiled.
    output_reg_map: HashMap<(u32, u32), u32>,
    /// Next free register. Monotonic; registers are never reused.
    next_reg: u32,
}

impl<'a> CompileBuilder<'a> {
    pub fn new(graph: &'a Graph, plugin_registry: Option<&'a PluginRegistry>) -> Self {
        let connection_map = graph
            .connections
            .iter()
            .map(|connection| {
                (
                    (connection.to_node, connection.to_port),
                    (connection.from_node, connection.from_port),
                )
            })
            .collect();

        Self {
            graph,
            plugin_registry,

            tape: Tape {
                opcodes: Vec::new(),
                op_node_owner: Vec::new(),
                metadata: Vec::new(),
                input_base: Vec::new(),
                output_base: Vec::new(),
                inputs: Vec::new(),
                input_binding_kinds: Vec::new(),
                outputs: Vec::new(),
                constants: Vec::new(),
                reg_owner: Vec::new(),
                nodes: Vec::new(),
                node_index: HashMap::new(),
                input_slots: BTreeMap::new(),
                output_slots: BTreeMap::new(),
            },

            patch_map: HashMap::new(),

            connection_map,
            output_reg_map: HashMap::new(),
            next_reg: 0,
        }
    }

    pub fn compile(mut self) -> Result<CompileOutput, CompilerError> {
        for node in &self.graph.nodes {
            self.compile_node(node)?;
        }

        #[cfg(debug_assertions)]
        self.tape.assert_consistent();

        Ok(CompileOutput {
            tape: self.tape,
            patch_map: self.patch_map,
        })
    }

    fn compile_node(&mut self, node: &NodeInstance) -> Result<(), CompilerError> {
        let op_start = self.tape.opcodes.len() as u32;

        let mut info = if let Some(def) = CORE_REGISTRY.get_node(node.def_id) {
            self.compile_core_node(node, def)
        } else if let Some(decl) = self.plugin_registry.and_then(|registry| {
            registry
                .get_node_declaration(node.def_id.0)
                .map(|(_, declaration)| declaration)
        }) {
            self.compile_plugin_node(node, node.def_id.0, decl)
        } else {
            return Err(CompilerError::UnknownNode {
                node_id: node.id,
                definition_id: node.def_id.0,
            });
        };

        info.ops = op_start..self.tape.opcodes.len() as u32;
        self.tape
            .node_index
            .insert(info.id, self.tape.nodes.len() as u32);
        self.tape.nodes.push(info);

        Ok(())
    }

    fn compile_core_node(&mut self, node: &NodeInstance, def: &NodeDef) -> NodeInfo {
        let fingerprint = def
            .signature
            .inputs
            .iter()
            .enumerate()
            .map(|(index, port_def)| {
                let port = index as u32;
                NodeInputFingerprint {
                    port,
                    kind: self.fingerprint_kind_for(&port_def.data_type, node.id, port),
                }
            })
            .collect();

        for op in def.lowering.iter() {
            self.tape.opcodes.push(op.op as u32);
            self.tape.op_node_owner.push(node.id);
            self.tape.metadata.push(node.metadata.clone());
            self.tape.input_base.push(self.tape.inputs.len() as u32);
            self.tape.output_base.push(self.tape.outputs.len() as u32);

            let base_slot = self.tape.inputs.len();
            let mut slot_offset = 0usize;

            for &port_idx in op.inputs.iter() {
                let slot = base_slot + slot_offset;

                self.tape
                    .input_slots
                    .insert(pack_node_port(node.id, port_idx), slot as u32);

                let port_def = &def.signature.inputs[port_idx as usize];

                self.compile_input(
                    node,
                    port_idx,
                    &port_def.data_type,
                    port_def.default_value.as_ref(),
                    slot,
                    &mut slot_offset,
                );
            }

            for &port_idx in op.outputs.iter() {
                self.emit_output(node.id, port_idx);
            }
        }

        NodeInfo {
            id: node.id,
            ops: 0..0,
            policy: def.exec_policy,
            view: def.view,
            geometry: def.geometry_requirements,
            fingerprint,
        }
    }

    fn compile_plugin_node(
        &mut self,
        node: &NodeInstance,
        opcode: u32,
        decl: &NodeDeclaration,
    ) -> NodeInfo {
        let fingerprint = decl
            .inputs
            .iter()
            .enumerate()
            .map(|(index, port_def)| {
                let port = index as u32;
                NodeInputFingerprint {
                    port,
                    kind: self.fingerprint_kind_for(&port_def.data_type, node.id, port),
                }
            })
            .collect();

        self.tape.opcodes.push(opcode);
        self.tape.op_node_owner.push(node.id);
        self.tape.metadata.push(node.metadata.clone());
        self.tape.input_base.push(self.tape.inputs.len() as u32);
        self.tape.output_base.push(self.tape.outputs.len() as u32);

        let base_slot = self.tape.inputs.len();
        let mut slot_offset = 0usize;

        for (index, port_def) in decl.inputs.iter().enumerate() {
            let port_idx = index as u32;
            let slot = base_slot + slot_offset;

            self.tape
                .input_slots
                .insert(pack_node_port(node.id, port_idx), slot as u32);

            self.compile_input(
                node,
                port_idx,
                &port_def.data_type,
                port_def.default_value.as_ref(),
                slot,
                &mut slot_offset,
            );
        }

        for ordinal in 0..decl.outputs.len() as u32 {
            self.emit_output(node.id, ordinal);
        }

        NodeInfo {
            id: node.id,
            ops: 0..0,
            policy: decl.exec_policy,
            view: decl.view,
            geometry: GeometryRequirements::default(),
            fingerprint,
        }
    }

    fn compile_input(
        &mut self,
        node: &NodeInstance,
        port_idx: u32,
        dtype: &PortDataType,
        default_value: Option<&PortDefaultValue>,
        current_slot: usize,
        port_slot_offset: &mut usize,
    ) {
        match dtype {
            PortDataType::Float | PortDataType::Int | PortDataType::Bool => {
                if let Some(src_reg) = self.resolve_connection_reg(node.id, port_idx) {
                    // Connected values contain a runtime register reference,
                    // not literal scalar bits.
                    self.push_input(src_reg, InputBindingKind::ConnectedValue);
                } else {
                    self.patch_map.insert(
                        (node.id, port_idx),
                        PatchEntry {
                            slot: current_slot,
                            dtype: dtype.clone(),
                        },
                    );

                    let value = find_input_value(node, port_idx)
                        .map(|value| scalar_to_u32(value, dtype))
                        .or_else(|| default_value.map(default_to_u32))
                        .unwrap_or(0);

                    self.push_input(value, InputBindingKind::InlineScalar);
                }

                *port_slot_offset += 1;
            }

            PortDataType::Vec3 => {
                if let Some(src_reg) = self.resolve_connection_reg(node.id, port_idx) {
                    // The first slot carries the register reference.
                    // All three slots receive binding metadata.
                    self.push_input(src_reg, InputBindingKind::ConnectedValue);
                    self.push_input(0, InputBindingKind::ConnectedValue);
                    self.push_input(0, InputBindingKind::ConnectedValue);
                } else {
                    self.patch_map.insert(
                        (node.id, port_idx),
                        PatchEntry {
                            slot: current_slot,
                            dtype: PortDataType::Vec3,
                        },
                    );

                    let value = extract_vec3(node, port_idx)
                        .or_else(|| {
                            default_value.as_ref().and_then(|default| {
                                if let PortDefaultValue::Vec3(value) = default {
                                    Some(*value)
                                } else {
                                    None
                                }
                            })
                        })
                        .unwrap_or([0.0, 0.0, 0.0]);

                    for component in value {
                        self.push_input(component.to_bits(), InputBindingKind::InlineVec3);
                    }
                }

                *port_slot_offset += 3;
            }

            PortDataType::Mesh
            | PortDataType::Object
            | PortDataType::Collection
            | PortDataType::Selection => {
                let src_reg = self
                    .resolve_connection_reg(node.id, port_idx)
                    .unwrap_or(u32::MAX);

                self.push_input(src_reg, InputBindingKind::ConnectedValue);

                *port_slot_offset += 1;
            }

            PortDataType::String | PortDataType::File => {
                if let Some(src_reg) = self.resolve_connection_reg(node.id, port_idx) {
                    self.push_input(src_reg, InputBindingKind::ConnectedValue);

                    *port_slot_offset += 1;
                } else {
                    self.patch_map.insert(
                        (node.id, port_idx),
                        PatchEntry {
                            slot: current_slot,
                            dtype: PortDataType::String,
                        },
                    );

                    let s = find_input_value(node, port_idx)
                        .and_then(|v| v.as_str())
                        .map(|s| s.to_string())
                        .or_else(|| default_value.and_then(default_to_string))
                        .unwrap_or_default();

                    let (offset, len) = self.push_string_constant(&s);

                    self.push_input(offset, InputBindingKind::InlineString);
                    self.push_input(len, InputBindingKind::InlineString);

                    *port_slot_offset += 2;
                }
            }
        }
    }

    fn resolve_connection_reg(&self, node_id: u32, port_idx: u32) -> Option<u32> {
        self.connection_map
            .get(&(node_id, port_idx))
            .and_then(|(from_node, from_port)| {
                self.output_reg_map.get(&(*from_node, *from_port)).copied()
            })
    }

    fn push_input(&mut self, value: u32, kind: InputBindingKind) {
        self.tape.inputs.push(value);
        self.tape.input_binding_kinds.push(kind);
    }

    fn push_string_constant(&mut self, value: &str) -> (u32, u32) {
        let offset = self.tape.constants.len() as u32;
        let bytes = value.as_bytes();

        self.tape.constants.extend_from_slice(bytes);

        (offset, bytes.len() as u32)
    }

    fn emit_output(&mut self, node_id: u32, port_idx: u32) {
        let slot = self.tape.outputs.len() as u32;

        self.tape
            .output_slots
            .insert(pack_node_port(node_id, port_idx), slot);

        let register = self.output_register(node_id, port_idx);

        self.tape.outputs.push(register);

        // Registers are allocated densely, so a new register is exactly the next index.
        if register as usize == self.tape.reg_owner.len() {
            self.tape.reg_owner.push(node_id);
        }
    }

    fn output_register(&mut self, node_id: u32, port_idx: u32) -> u32 {
        if let Some(&register) = self.output_reg_map.get(&(node_id, port_idx)) {
            return register;
        }

        let register = self.next_reg;
        self.next_reg += 1;

        self.output_reg_map.insert((node_id, port_idx), register);

        register
    }

    fn fingerprint_kind_for(
        &self,
        dtype: &PortDataType,
        node_id: u32,
        port_idx: u32,
    ) -> NodeFingerprintInputKind {
        if self.resolve_connection_reg(node_id, port_idx).is_some() {
            return NodeFingerprintInputKind::ValueRef;
        }
        match dtype {
            PortDataType::Float | PortDataType::Int | PortDataType::Bool => {
                NodeFingerprintInputKind::ScalarBits
            }
            PortDataType::Vec3 => NodeFingerprintInputKind::Vec3Bits,
            PortDataType::String => NodeFingerprintInputKind::StringBytes,
            PortDataType::File => NodeFingerprintInputKind::AssetRef,
            PortDataType::Mesh
            | PortDataType::Object
            | PortDataType::Collection
            | PortDataType::Selection => NodeFingerprintInputKind::ValueRef,
        }
    }
}

pub fn pack_node_port(node_id: u32, port: u32) -> u64 {
    ((node_id as u64) << 32) | port as u64
}

fn find_input_value(node: &NodeInstance, port: u32) -> Option<&JValue> {
    node.inputs
        .iter()
        .find(|iv| iv.port == port)
        .map(|iv| &iv.value)
}

fn scalar_to_u32(v: &JValue, dtype: &PortDataType) -> u32 {
    match dtype {
        PortDataType::Float => (v.as_f64().unwrap_or(0.0) as f32).to_bits(),
        PortDataType::Int => v.as_i64().unwrap_or(0) as u32,
        PortDataType::Bool => u32::from(v.as_bool().unwrap_or(false)),
        _ => 0,
    }
}

fn default_to_u32(def: &PortDefaultValue) -> u32 {
    match def {
        PortDefaultValue::Float(f) => f.to_bits(),
        PortDefaultValue::Int(i) => *i as u32,
        PortDefaultValue::Bool(b) => u32::from(*b),
        PortDefaultValue::Vec3(_) | PortDefaultValue::String(_) => 0,
    }
}

fn extract_vec3(node: &NodeInstance, port: u32) -> Option<[f32; 3]> {
    let arr = find_input_value(node, port)?.as_array()?;
    if arr.len() >= 3 {
        Some([
            arr[0].as_f64().unwrap_or(0.0) as f32,
            arr[1].as_f64().unwrap_or(0.0) as f32,
            arr[2].as_f64().unwrap_or(0.0) as f32,
        ])
    } else {
        None
    }
}

fn default_to_string(def: &PortDefaultValue) -> Option<String> {
    match def {
        PortDefaultValue::String(s) => Some((*s).to_string()),
        _ => None,
    }
}
