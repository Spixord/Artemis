use crate::core::nodes::types::NodeDef;
use crate::core::plugin::registry::PluginRegistry;
use crate::core::registry::CORE_REGISTRY;
use crate::core::runtime::graph::types::{Compiler, Graph, NodeInstance};
use crate::core::runtime::types::{
    CompiledSegment, ExecKind, InputBindingKind, NodeFingerprintInputKind, NodeInputFingerprint,
    OpSource, PatchEntry, PatchMap, Tape,
};
use artemis_plugin_api::{NodeDeclaration, PortDataType, PortDefaultValue};
use serde_json::Value as JValue;
use std::collections::{BTreeMap, HashMap};

enum ResolvedNode<'a> {
    Core(&'a NodeDef),
    Plugin {
        opcode: u32,
        decl: &'a NodeDeclaration,
    },
}

impl Compiler {
    pub fn compile(graph: &Graph, plugin_registry: Option<&PluginRegistry>) -> (Tape, PatchMap) {
        let registry = &*CORE_REGISTRY;

        let mut tape = Tape {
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
        };

        let mut patch_map: PatchMap = HashMap::new();

        let connection_map: HashMap<(u32, u32), (u32, u32)> = graph
            .connections
            .iter()
            .map(|c| ((c.to_node, c.to_port), (c.from_node, c.from_port)))
            .collect();

        let mut output_reg_map: HashMap<(u32, u32), u32> = HashMap::new();
        let mut next_reg: u32 = 0;

        let mut seg_kind: Option<ExecKind> = None;
        let mut seg_start: usize = 0;
        let mut seg_node: Option<u32> = None;

        for node in &graph.nodes {
            let resolved = if let Some(def) = registry.get_node(node.def_id) {
                ResolvedNode::Core(def)
            } else if let Some(plugin_reg) = plugin_registry {
                if let Some((_plugin_id, decl)) = plugin_reg.get_node_declaration(node.def_id.0) {
                    ResolvedNode::Plugin {
                        opcode: node.def_id.0,
                        decl,
                    }
                } else {
                    eprintln!("Warning: node def {:?} not found", node.def_id);
                    continue;
                }
            } else {
                eprintln!("Warning: node def {:?} not found", node.def_id);
                continue;
            };

            let node_start = tape.opcodes.len() as u32;
            let mut node_had_ops = false;

            match resolved {
                ResolvedNode::Core(node_def) => {
                    tape.node_order.push(node.id);
                    tape.node_exec_policy.insert(node.id, node_def.exec_policy);
                    tape.node_input_fingerprints.insert(
                        node.id,
                        node_def
                            .signature
                            .inputs
                            .iter()
                            .enumerate()
                            .map(|(idx, port_def)| NodeInputFingerprint {
                                port: idx as u32,
                                kind: fingerprint_kind_for(
                                    &port_def.data_type,
                                    node.id,
                                    idx as u32,
                                    &connection_map,
                                    &output_reg_map,
                                ),
                            })
                            .collect(),
                    );
                    tape.node_geometry_requirements
                        .insert(node.id, node_def.geometry_requirements);

                    for op_template in node_def.lowering.iter() {
                        node_had_ops = true;

                        let kind = if registry.get_shader(op_template.op).is_some() {
                            ExecKind::Gpu
                        } else {
                            ExecKind::Cpu
                        };

                        let op_idx = tape.opcodes.len();

                        match seg_kind {
                            Some(prev) if prev != kind => {
                                tape.segments.push(CompiledSegment {
                                    node_id: seg_node.unwrap_or(node.id),
                                    kind: prev,
                                    op_range: seg_start as u32..op_idx as u32,
                                });
                                seg_start = op_idx;
                                seg_kind = Some(kind);
                                seg_node = Some(node.id);
                            }
                            None => {
                                seg_kind = Some(kind);
                                seg_start = op_idx;
                                seg_node = Some(node.id);
                            }
                            _ => {}
                        }

                        tape.opcodes.push(op_template.op as u32);
                        tape.metadata.push(node.metadata.clone());
                        tape.op_node_owner.push(node.id);
                        tape.input_base.push(tape.inputs.len() as u32);
                        tape.output_base.push(tape.outputs.len() as u32);
                        tape.view_semantics.insert(node.id, node_def.view);

                        let op_base_slot = tape.inputs.len();
                        let mut port_slot_offset: usize = 0;

                        for &port_idx in op_template.inputs.iter() {
                            let current_slot = op_base_slot + port_slot_offset;
                            tape.input_slots
                                .insert(pack_node_port(node.id, port_idx), current_slot as u32);

                            let Some(port_def) = node_def.signature.inputs.get(port_idx as usize)
                            else {
                                push_tape_input(&mut tape, 0, InputBindingKind::InlineScalar);
                                port_slot_offset += 1;
                                continue;
                            };

                            let dtype = &port_def.data_type;

                            match dtype {
                                PortDataType::Float | PortDataType::Int | PortDataType::Bool => {
                                    if let Some(src_reg) = resolve_connection_reg(
                                        &connection_map,
                                        &output_reg_map,
                                        node.id,
                                        port_idx,
                                    ) {
                                        // Connected values contain a runtime register reference,
                                        // not literal scalar bits.
                                        push_tape_input(
                                            &mut tape,
                                            src_reg,
                                            InputBindingKind::ConnectedValue,
                                        );
                                    } else {
                                        patch_map.insert(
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
                                            .or_else(|| {
                                                port_def.default_value.as_ref().map(default_to_u32)
                                            })
                                            .unwrap_or(0);

                                        push_tape_input(
                                            &mut tape,
                                            value,
                                            InputBindingKind::InlineScalar,
                                        );
                                    }

                                    port_slot_offset += 1;
                                }

                                PortDataType::Vec3 => {
                                    if let Some(src_reg) = resolve_connection_reg(
                                        &connection_map,
                                        &output_reg_map,
                                        node.id,
                                        port_idx,
                                    ) {
                                        // The first slot carries the register reference.
                                        // All three slots receive binding metadata.
                                        push_tape_input(
                                            &mut tape,
                                            src_reg,
                                            InputBindingKind::ConnectedValue,
                                        );
                                        push_tape_input(
                                            &mut tape,
                                            0,
                                            InputBindingKind::ConnectedValue,
                                        );
                                        push_tape_input(
                                            &mut tape,
                                            0,
                                            InputBindingKind::ConnectedValue,
                                        );
                                    } else {
                                        patch_map.insert(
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
                                                port_def.default_value.as_ref().and_then(
                                                    |default| {
                                                        if let PortDefaultValue::Vec3(value) =
                                                            default
                                                        {
                                                            Some(*value)
                                                        } else {
                                                            None
                                                        }
                                                    },
                                                )
                                            })
                                            .unwrap_or([0.0, 0.0, 0.0]);

                                        for component in value {
                                            push_tape_input(
                                                &mut tape,
                                                component.to_bits(),
                                                InputBindingKind::InlineVec3,
                                            );
                                        }
                                    }

                                    port_slot_offset += 3;
                                }

                                PortDataType::Mesh
                                | PortDataType::Object
                                | PortDataType::Collection
                                | PortDataType::Selection => {
                                    let src_reg = resolve_connection_reg(
                                        &connection_map,
                                        &output_reg_map,
                                        node.id,
                                        port_idx,
                                    )
                                    .unwrap_or(u32::MAX);

                                    push_tape_input(
                                        &mut tape,
                                        src_reg,
                                        InputBindingKind::ConnectedValue,
                                    );

                                    port_slot_offset += 1;
                                }

                                PortDataType::String | PortDataType::File => {
                                    if let Some(src_reg) = resolve_connection_reg(
                                        &connection_map,
                                        &output_reg_map,
                                        node.id,
                                        port_idx,
                                    ) {
                                        push_tape_input(
                                            &mut tape,
                                            src_reg,
                                            InputBindingKind::ConnectedValue,
                                        );

                                        port_slot_offset += 1;
                                    } else {
                                        patch_map.insert(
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
                                            .or_else(|| {
                                                port_def
                                                    .default_value
                                                    .as_ref()
                                                    .and_then(default_to_string)
                                            })
                                            .unwrap_or_default();

                                        let (offset, len) = push_string_const(&mut tape, &s);

                                        push_tape_input(
                                            &mut tape,
                                            offset,
                                            InputBindingKind::InlineString,
                                        );
                                        push_tape_input(
                                            &mut tape,
                                            len,
                                            InputBindingKind::InlineString,
                                        );

                                        port_slot_offset += 2;
                                    }
                                }
                            }
                        }

                        for &port_idx in op_template.outputs.iter() {
                            let out_slot = tape.outputs.len() as u32;

                            tape.output_slots
                                .insert(pack_node_port(node.id, port_idx), out_slot);

                            let reg =
                                *output_reg_map
                                    .entry((node.id, port_idx))
                                    .or_insert_with(|| {
                                        let reg = next_reg;
                                        next_reg += 1;
                                        reg
                                    });

                            tape.outputs.push(reg);
                            tape.output_owner.push(node.id);
                            tape.output_reg_owner.insert(reg, node.id);
                        }
                    }
                }

                ResolvedNode::Plugin { opcode, decl } => {
                    node_had_ops = true;

                    let kind = ExecKind::Cpu;
                    let op_idx = tape.opcodes.len();

                    match seg_kind {
                        Some(prev) if prev != kind => {
                            tape.segments.push(CompiledSegment {
                                node_id: seg_node.unwrap_or(node.id),
                                kind: prev,
                                op_range: seg_start as u32..op_idx as u32,
                            });
                            seg_start = op_idx;
                            seg_kind = Some(kind);
                            seg_node = Some(node.id);
                        }
                        None => {
                            seg_kind = Some(kind);
                            seg_start = op_idx;
                            seg_node = Some(node.id);
                        }
                        _ => {}
                    }

                    tape.opcodes.push(opcode);
                    tape.op_sources.push(OpSource::Plugin { opcode });
                    tape.metadata.push(node.metadata.clone());
                    tape.op_node_owner.push(node.id);
                    tape.input_base.push(tape.inputs.len() as u32);
                    tape.output_base.push(tape.outputs.len() as u32);
                    tape.view_semantics.insert(node.id, decl.view);

                    let op_base_slot = tape.inputs.len();
                    let mut port_slot_offset: usize = 0;

                    tape.node_order.push(node.id);
                    tape.node_exec_policy.insert(node.id, decl.exec_policy);
                    tape.node_input_fingerprints.insert(
                        node.id,
                        decl.inputs
                            .iter()
                            .enumerate()
                            .map(|(idx, port_def)| NodeInputFingerprint {
                                port: idx as u32,
                                kind: fingerprint_kind_for(
                                    &port_def.data_type,
                                    node.id,
                                    idx as u32,
                                    &connection_map,
                                    &output_reg_map,
                                ),
                            })
                            .collect(),
                    );

                    for (port_idx_usize, port_def) in decl.inputs.iter().enumerate() {
                        let port_idx = port_idx_usize as u32;
                        let current_slot = op_base_slot + port_slot_offset;
                        tape.input_slots
                            .insert(pack_node_port(node.id, port_idx), current_slot as u32);

                        match port_def.data_type {
                            PortDataType::Float | PortDataType::Int | PortDataType::Bool => {
                                patch_map.insert(
                                    (node.id, port_idx),
                                    PatchEntry {
                                        slot: current_slot,
                                        width: 1,
                                        dtype: port_def.data_type,
                                        kind: InputBindingKind::InlineScalar,
                                        needs_recompile: false,
                                    },
                                );

                                let v = find_input_value(node, port_idx)
                                    .map(|val| scalar_to_u32(val, &port_def.data_type))
                                    .or_else(|| port_def.default_value.as_ref().map(default_to_u32))
                                    .unwrap_or(0);

                                tape.inputs.push(v);
                                port_slot_offset += 1;
                            }
                            PortDataType::Vec3 => {
                                patch_map.insert(
                                    (node.id, port_idx),
                                    PatchEntry {
                                        slot: current_slot,
                                        width: 3,
                                        dtype: PortDataType::Vec3,
                                        kind: InputBindingKind::InlineVec3,
                                        needs_recompile: false,
                                    },
                                );

                                let vec = extract_vec3(node, port_idx)
                                    .or_else(|| {
                                        port_def.default_value.as_ref().and_then(|d| {
                                            if let PortDefaultValue::Vec3(v) = d {
                                                Some(*v)
                                            } else {
                                                None
                                            }
                                        })
                                    })
                                    .unwrap_or([0.0, 0.0, 0.0]);

                                for f in vec {
                                    tape.inputs.push(f.to_bits());
                                }
                                port_slot_offset += 3;
                            }
                            PortDataType::Mesh
                            | PortDataType::Object
                            | PortDataType::Collection
                            | PortDataType::Selection => {
                                let src_reg = resolve_connection_reg(
                                    &connection_map,
                                    &output_reg_map,
                                    node.id,
                                    port_idx,
                                )
                                .unwrap_or(u32::MAX);

                                patch_map.insert(
                                    (node.id, port_idx),
                                    PatchEntry {
                                        slot: current_slot,
                                        width: 1,
                                        dtype: port_def.data_type,
                                        kind: InputBindingKind::ConnectedValue,
                                        needs_recompile: false,
                                    },
                                );

                                tape.inputs.push(src_reg);
                                port_slot_offset += 1;
                            }

                            PortDataType::String | PortDataType::File => {
                                if let Some(src_reg) = resolve_connection_reg(
                                    &connection_map,
                                    &output_reg_map,
                                    node.id,
                                    port_idx,
                                ) {
                                    patch_map.insert(
                                        (node.id, port_idx),
                                        PatchEntry {
                                            slot: current_slot,
                                            width: 1,
                                            dtype: port_def.data_type,
                                            kind: InputBindingKind::ConnectedValue,
                                            needs_recompile: false,
                                        },
                                    );

                                    tape.inputs.push(src_reg);
                                    port_slot_offset += 1;
                                } else {
                                    patch_map.insert(
                                        (node.id, port_idx),
                                        PatchEntry {
                                            slot: current_slot,
                                            width: 2,
                                            dtype: PortDataType::String,
                                            kind: InputBindingKind::InlineString,
                                            needs_recompile: false,
                                        },
                                    );

                                    let s = port_def
                                        .default_value
                                        .as_ref()
                                        .and_then(default_to_string)
                                        .or_else(|| {
                                            find_input_value(node, port_idx)
                                                .and_then(|v| v.as_str())
                                                .map(|s| s.to_string())
                                        })
                                        .unwrap_or_default();

                                    let (offset, len) = push_string_const(&mut tape, &s);
                                    tape.inputs.push(offset);
                                    tape.inputs.push(len);
                                    port_slot_offset += 2;
                                }
                            }
                        }
                    }

                    for ordinal in 0..decl.outputs.len() {
                        let out_slot = tape.outputs.len() as u32;
                        tape.output_slots
                            .insert(pack_node_port(node.id, ordinal as u32), out_slot);

                        let reg = *output_reg_map
                            .entry((node.id, ordinal as u32))
                            .or_insert_with(|| {
                                let r = next_reg;
                                next_reg += 1;
                                r
                            });

                        tape.outputs.push(reg);
                        tape.output_owner.push(node.id);
                        tape.output_reg_owner.insert(reg, node.id);
                    }
                }
            }

            if node_had_ops {
                tape.node_op_ranges
                    .insert(node.id, node_start..tape.opcodes.len() as u32);
            }
        }

        if let Some(kind) = seg_kind {
            tape.segments.push(CompiledSegment {
                node_id: seg_node.unwrap_or(0),
                kind,
                op_range: seg_start as u32..tape.opcodes.len() as u32,
            });
        }

        (tape, patch_map)
    }
}

pub fn pack_node_port(node_id: u32, port: u32) -> u64 {
    ((node_id as u64) << 32) | port as u64
}

fn resolve_connection_reg(
    connection_map: &HashMap<(u32, u32), (u32, u32)>,
    output_reg_map: &HashMap<(u32, u32), u32>,
    to_node: u32,
    to_port: u32,
) -> Option<u32> {
    connection_map
        .get(&(to_node, to_port))
        .and_then(|(from_node, from_port)| output_reg_map.get(&(*from_node, *from_port)).copied())
}

fn fingerprint_kind_for(
    dtype: &PortDataType,
    node_id: u32,
    port_idx: u32,
    connection_map: &HashMap<(u32, u32), (u32, u32)>,
    output_reg_map: &HashMap<(u32, u32), u32>,
) -> NodeFingerprintInputKind {
    if resolve_connection_reg(connection_map, output_reg_map, node_id, port_idx).is_some() {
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

fn push_string_const(tape: &mut Tape, s: &str) -> (u32, u32) {
    let offset = tape.constants.len() as u32;
    let bytes = s.as_bytes();
    tape.constants.extend_from_slice(bytes);
    (offset, bytes.len() as u32)
}

fn push_tape_input(tape: &mut Tape, value: u32, kind: InputBindingKind) {
    tape.inputs.push(value);
    tape.input_binding_kinds.push(kind);
}
