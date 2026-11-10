use crate::core::nodes::types::NodeDef;
use crate::core::plugin::registry::PluginRegistry;
use crate::core::registry::CORE_REGISTRY;
use crate::core::runtime::graph::error::CompilerError;
use crate::core::runtime::graph::types::{Graph, NodeInstance};
use crate::core::runtime::types::{
    CompiledSegment, ExecKind, InputBindingKind, NodeFingerprintInputKind, NodeInputFingerprint,
    OpSource, PatchEntry, PatchMap, Tape,
};
use artemis_plugin_api::{NodeDeclaration, PortDataType, PortDefaultValue};
use serde_json::Value as JValue;
use std::collections::{BTreeMap, HashMap};

#[derive(Debug, Default, Clone, Copy)]
pub struct Compiler;

pub struct CompileOutput {
    pub tape: Tape,
    pub patch_map: PatchMap,
}

impl Compiler {
    pub fn new() -> Self {
        Self
    }

    pub fn compile(
        graph: &Graph,
        plugin_registry: Option<&PluginRegistry>,
    ) -> Result<CompileOutput, CompilerError> {
        CompileBuilder::new(graph, plugin_registry).compile()
    }
}

pub struct CompileBuilder<'a> {
    graph: &'a Graph,
    plugin_registry: Option<&'a PluginRegistry>,

    tape: Tape,
    patch_map: PatchMap,

    connection_map: HashMap<(u32, u32), (u32, u32)>,
    output_reg_map: HashMap<(u32, u32), u32>,
    next_reg: u32,

    segment_kind: Option<ExecKind>,
    segment_start: usize,
    segment_node: Option<u32>,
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
                op_sources: Vec::new(),
                input_base: Vec::new(),
                output_base: Vec::new(),
                inputs: Vec::new(),
                outputs: Vec::new(),
                segments: Vec::new(),
                constants: Vec::new(),
                metadata: Vec::new(),
                output_owner: Vec::new(),
                op_node_owner: Vec::new(),
                node_op_ranges: BTreeMap::new(),
                view_semantics: BTreeMap::new(),
                input_slots: BTreeMap::new(),
                output_slots: BTreeMap::new(),
                node_order: Vec::new(),
                node_exec_policy: BTreeMap::new(),
                node_input_fingerprints: BTreeMap::new(),
                node_geometry_requirements: BTreeMap::new(),
                output_reg_owner: BTreeMap::new(),
                input_binding_kinds: Vec::new(),
            },

            patch_map: HashMap::new(),

            connection_map,
            output_reg_map: HashMap::new(),
            next_reg: 0,

            segment_kind: None,
            segment_start: 0,
            segment_node: None,
        }
    }

    pub fn compile(mut self) -> Result<CompileOutput, CompilerError> {
        for node in &self.graph.nodes {
            self.compile_node(node)?;
        }

        self.finish_segment();

        Ok(CompileOutput {
            tape: self.tape,
            patch_map: self.patch_map,
        })
    }

    fn compile_node(&mut self, node: &NodeInstance) -> Result<(), CompilerError> {
        let node_start = self.tape.opcodes.len();

        let core_def = {
            let registry = &*CORE_REGISTRY;
            registry.get_node(node.def_id)
        };

        if let Some(definition) = core_def {
            self.compile_core_node(node, definition);
        } else {
            let plugin_definition = self.plugin_registry.and_then(|registry| {
                registry
                    .get_node_declaration(node.def_id.0)
                    .map(|(_, declaration)| declaration)
            });

            if let Some(declaration) = plugin_definition {
                self.compile_plugin_node(node, node.def_id.0, declaration);
            } else {
                return Err(CompilerError::UnknownNode {
                    node_id: node.id,
                    definition_id: node.def_id.0,
                });
            }
        }

        let node_end = self.tape.opcodes.len();

        if node_start < node_end {
            self.tape
                .node_op_ranges
                .insert(node.id, node_start as u32..node_end as u32);
        }

        Ok(())
    }

    fn compile_core_node(&mut self, node: &NodeInstance, node_def: &NodeDef) {
        self.tape.node_order.push(node.id);
        self.tape
            .node_exec_policy
            .insert(node.id, node_def.exec_policy);

        let fingerprints = node_def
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

        self.tape
            .node_input_fingerprints
            .insert(node.id, fingerprints);

        self.tape
            .node_geometry_requirements
            .insert(node.id, node_def.geometry_requirements);

        for op_template in node_def.lowering.iter() {
            // let kind = {
            //     let registry = &*CORE_REGISTRY;
            //
            //     if registry.get_shader(op_template.op).is_some() {
            //         ExecKind::Gpu
            //     } else {
            //         ExecKind::Cpu
            //     }
            // };
            //
            // let op_idx = self.begin_op(node.id, kind);

            self.tape.opcodes.push(op_template.op as u32);
            self.tape.metadata.push(node.metadata.clone());
            self.tape.op_node_owner.push(node.id);

            self.tape.input_base.push(self.tape.inputs.len() as u32);

            self.tape.output_base.push(self.tape.outputs.len() as u32);

            self.tape.view_semantics.insert(node.id, node_def.view);

            let op_base_slot = self.tape.inputs.len();
            let mut port_slot_offset = 0usize;

            for &port_idx in op_template.inputs.iter() {
                let current_slot = op_base_slot + port_slot_offset;

                self.tape
                    .input_slots
                    .insert(pack_node_port(node.id, port_idx), current_slot as u32);

                let Some(port_def) = node_def.signature.inputs.get(port_idx as usize) else {
                    self.push_input(0, InputBindingKind::InlineScalar);
                    port_slot_offset += 1;
                    continue;
                };

                self.compile_core_input(
                    node,
                    port_idx,
                    &port_def.data_type,
                    port_def.default_value.as_ref(),
                    current_slot,
                    &mut port_slot_offset,
                );
            }

            for &port_idx in op_template.outputs.iter() {
                self.emit_output(node.id, port_idx);
            }
        }
    }

    fn compile_core_input(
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
                            width: 1,
                            dtype: dtype.clone(),
                            kind: InputBindingKind::InlineScalar,
                            needs_recompile: false,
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
                            width: 3,
                            dtype: PortDataType::Vec3,
                            kind: InputBindingKind::InlineVec3,
                            needs_recompile: false,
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
                            width: 2,
                            dtype: PortDataType::String,
                            kind: InputBindingKind::InlineString,
                            needs_recompile: false,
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

    fn compile_plugin_node(
        &mut self,
        node: &NodeInstance,
        opcode: u32,
        declaration: &NodeDeclaration,
    ) {
        self.tape.node_order.push(node.id);

        self.tape
            .node_exec_policy
            .insert(node.id, declaration.exec_policy);

        let fingerprints = declaration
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

        self.tape
            .node_input_fingerprints
            .insert(node.id, fingerprints);

        // let op_idx = self.begin_op(node.id, ExecKind::Cpu);

        self.tape.opcodes.push(opcode);
        self.tape.op_sources.push(OpSource::Plugin { opcode });

        self.tape.metadata.push(node.metadata.clone());
        self.tape.op_node_owner.push(node.id);

        self.tape.input_base.push(self.tape.inputs.len() as u32);

        self.tape.output_base.push(self.tape.outputs.len() as u32);

        self.tape.view_semantics.insert(node.id, declaration.view);

        let op_base_slot = self.tape.inputs.len();
        let mut port_slot_offset = 0usize;

        for (port_idx_usize, port_def) in declaration.inputs.iter().enumerate() {
            let port_idx = port_idx_usize as u32;
            let current_slot = op_base_slot + port_slot_offset;

            self.tape
                .input_slots
                .insert(pack_node_port(node.id, port_idx), current_slot as u32);

            self.compile_plugin_input(
                node,
                port_idx,
                &port_def.data_type,
                port_def.default_value.as_ref(),
                current_slot,
                &mut port_slot_offset,
            );
        }

        for ordinal in 0..declaration.outputs.len() {
            self.emit_output(node.id, ordinal as u32);
        }
    }

    fn compile_plugin_input(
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
                self.patch_map.insert(
                    (node.id, port_idx),
                    PatchEntry {
                        slot: current_slot,
                        width: 1,
                        dtype: dtype.clone(),
                        kind: InputBindingKind::InlineScalar,
                        needs_recompile: false,
                    },
                );

                let value = find_input_value(node, port_idx)
                    .map(|val| scalar_to_u32(val, dtype))
                    .or_else(|| default_value.map(default_to_u32))
                    .unwrap_or(0);

                self.push_input(value, InputBindingKind::InlineScalar);

                *port_slot_offset += 1;
            }
            PortDataType::Vec3 => {
                self.patch_map.insert(
                    (node.id, port_idx),
                    PatchEntry {
                        slot: current_slot,
                        width: 3,
                        dtype: PortDataType::Vec3,
                        kind: InputBindingKind::InlineVec3,
                        needs_recompile: false,
                    },
                );

                let value = extract_vec3(node, port_idx)
                    .or_else(|| {
                        default_value.and_then(|default| match default {
                            PortDefaultValue::Vec3(value) => Some(*value),
                            _ => None,
                        })
                    })
                    .unwrap_or([0.0, 0.0, 0.0]);

                for component in value {
                    self.push_input(component.to_bits(), InputBindingKind::InlineVec3);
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

                self.patch_map.insert(
                    (node.id, port_idx),
                    PatchEntry {
                        slot: current_slot,
                        width: 1,
                        dtype: dtype.clone(),
                        kind: InputBindingKind::ConnectedValue,
                        needs_recompile: false,
                    },
                );

                self.push_input(src_reg, InputBindingKind::ConnectedValue);

                *port_slot_offset += 1;
            }

            PortDataType::String | PortDataType::File => {
                if let Some(src_reg) = self.resolve_connection_reg(node.id, port_idx) {
                    self.patch_map.insert(
                        (node.id, port_idx),
                        PatchEntry {
                            slot: current_slot,
                            width: 1,
                            dtype: dtype.clone(),
                            kind: InputBindingKind::ConnectedValue,
                            needs_recompile: false,
                        },
                    );

                    self.push_input(src_reg, InputBindingKind::ConnectedValue);

                    *port_slot_offset += 1;
                } else {
                    self.patch_map.insert(
                        (node.id, port_idx),
                        PatchEntry {
                            slot: current_slot,
                            width: 2,
                            dtype: PortDataType::String,
                            kind: InputBindingKind::InlineString,
                            needs_recompile: false,
                        },
                    );

                    let value = default_value
                        .and_then(default_to_string)
                        .or_else(|| {
                            find_input_value(node, port_idx)
                                .and_then(|value| value.as_str())
                                .map(str::to_owned)
                        })
                        .unwrap_or_default();

                    let (offset, len) = self.push_string_constant(&value);

                    self.push_input(offset, InputBindingKind::InlineString);
                    self.push_input(len, InputBindingKind::InlineString);

                    *port_slot_offset += 2;
                }
            }
        }
    }

    fn begin_op(&mut self, node_id: u32, kind: ExecKind) -> usize {
        let op_idx = self.tape.opcodes.len();

        match self.segment_kind {
            Some(previous_kind) if previous_kind != kind => {
                self.tape.segments.push(CompiledSegment {
                    node_id: self.segment_node.unwrap_or(node_id),
                    kind: previous_kind,
                    op_range: self.segment_start as u32..op_idx as u32,
                });

                self.segment_start = op_idx;
                self.segment_kind = Some(kind);
                self.segment_node = Some(node_id);
            }

            None => {
                self.segment_start = op_idx;
                self.segment_kind = Some(kind);
                self.segment_node = Some(node_id);
            }

            _ => {}
        }

        op_idx
    }

    fn finish_segment(&mut self) {
        let Some(kind) = self.segment_kind else {
            return;
        };

        let end = self.tape.opcodes.len();

        if self.segment_start < end {
            self.tape.segments.push(CompiledSegment {
                node_id: self.segment_node.unwrap_or(0),
                kind,
                op_range: self.segment_start as u32..end as u32,
            });
        }

        self.segment_kind = None;
        self.segment_node = None;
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
        let output_slot = self.tape.outputs.len() as u32;

        self.tape
            .output_slots
            .insert(pack_node_port(node_id, port_idx), output_slot);

        let register = self.output_register(node_id, port_idx);

        self.tape.outputs.push(register);
        self.tape.output_owner.push(node_id);
        self.tape.output_reg_owner.insert(register, node_id);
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
        PortDefaultValue::Vec3(_) => {
            panic!("Vec3 must not be passed to default_to_u32")
        }
        PortDefaultValue::String(_) => {
            panic!("String must not be passed to default_to_u32")
        }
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
