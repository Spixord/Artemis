use crate::core::nodes::graph::types::{Compiler, Graph, NodeInstance};
use crate::core::nodes::types::{
    DataType, DefaultValue, ExecSegment, NodeSegment, OpCode, SEL_CONNECTED_SENTINEL, Tape,
};
use crate::core::registry::CORE_REGISTRY;
use serde_json::Value as JValue;

/// def_id value serialized by Angular for virtual Input nodes.
/// Angular sends `{ "def_id": { "0": 4294770687 } }` which is 0xFFFEFFFF.
pub const VIRTUAL_INPUT_NODE_DEF: u32 = 0xFFFE_FFFF;

impl Compiler {
    pub fn compile(graph: &Graph) -> Tape {
        let registry = &*CORE_REGISTRY;

        let mut tape = Tape {
            opcodes: Vec::new(),
            input_base: Vec::new(),
            output_base: Vec::new(),
            inputs: Vec::new(),
            outputs: Vec::new(), // flat list; output_base[i] is an index INTO this
            segments: Vec::new(),
            constants: Vec::new(),
            node_segments: Vec::new(),
        };

        // ── Pass 1: pre-assign virtual register numbers ───────────────────────
        //
        // `output_reg_map[(node_id, port_ordinal)]` → virtual register u32.
        // port_ordinal is the 0-based position within op_template.outputs,
        // NOT the value stored there (which is also 0-based, but could differ
        // if a node's lowering uses non-contiguous port indices).
        //
        // This pass only builds the mapping; tape.outputs is NOT written here.
        // Pass 2 appends to tape.outputs in opcode-emission order so that
        // output_base[op_idx] is a valid index into tape.outputs.
        let mut output_reg_map: std::collections::HashMap<(u32, u32), u32> =
            std::collections::HashMap::new();
        {
            let mut reg: u32 = 0;
            for node in &graph.nodes {
                if node.def_id.0 == VIRTUAL_INPUT_NODE_DEF {
                    // One CopyMeshHandle opcode → one output port (Mesh at ordinal 0)
                    output_reg_map.insert((node.id, 0), reg);
                    reg += 1;
                    continue;
                }
                let node_def = match registry.get_node(node.def_id) {
                    Some(d) => d,
                    None => continue,
                };
                for op_template in node_def.lowering.iter() {
                    for (ordinal, _) in op_template.outputs.iter().enumerate() {
                        output_reg_map.insert((node.id, ordinal as u32), reg);
                        reg += 1;
                    }
                }
            }
        }

        // ── Pass 2: emit opcodes ──────────────────────────────────────────────
        let mut seg_start: usize = 0;
        let mut seg_is_gpu: Option<bool> = None;

        for node in &graph.nodes {
            let node_opcode_start = tape.opcodes.len() as u32;

            if node.def_id.0 == VIRTUAL_INPUT_NODE_DEF {
                Self::emit_virtual_input(
                    node,
                    &mut tape,
                    &output_reg_map,
                    &mut seg_start,
                    &mut seg_is_gpu,
                );
            } else {
                let node_def = match registry.get_node(node.def_id) {
                    Some(d) => d,
                    None => {
                        eprintln!("Warning: node def {:?} not found", node.def_id);
                        continue;
                    }
                };

                for op_template in node_def.lowering.iter() {
                    let is_gpu = registry.get_shader(op_template.op).is_some();
                    let next_idx = tape.opcodes.len();

                    // Segment boundary bookkeeping
                    match seg_is_gpu {
                        Some(prev) if prev != is_gpu => {
                            tape.segments.push(make_segment(
                                prev,
                                seg_start as u32,
                                next_idx as u32,
                            ));
                            seg_start = next_idx;
                            seg_is_gpu = Some(is_gpu);
                        }
                        None => {
                            seg_is_gpu = Some(is_gpu);
                            seg_start = next_idx;
                        }
                        _ => {}
                    }

                    tape.opcodes.push(op_template.op as u32);
                    tape.input_base.push(tape.inputs.len() as u32);
                    // output_base[op_idx] = index of first output entry for this opcode
                    tape.output_base.push(tape.outputs.len() as u32);

                    // ── Input slots ───────────────────────────────────────────
                    for &port_idx in op_template.inputs.iter() {
                        let port_def = node_def.signature.inputs.get(port_idx as usize);
                        let dtype = port_def.map(|p| &p.data_type);

                        match dtype {
                            Some(DataType::Mesh) => {
                                let src_reg =
                                    resolve_connection(graph, node.id, port_idx, &output_reg_map)
                                        .unwrap_or(0);
                                tape.inputs.push(src_reg);
                            }

                            Some(DataType::Selection) => {
                                if let Some(src_reg) =
                                    resolve_connection(graph, node.id, port_idx, &output_reg_map)
                                {
                                    tape.inputs.push(SEL_CONNECTED_SENTINEL);
                                    tape.inputs.push(src_reg);
                                } else {
                                    let indices = extract_selection_indices(node, port_idx);
                                    let byte_offset = tape.constants.len() as u32;
                                    for &idx in &indices {
                                        tape.constants.extend_from_slice(&idx.to_le_bytes());
                                    }
                                    tape.inputs.push(byte_offset);
                                    tape.inputs.push(indices.len() as u32);
                                }
                            }

                            Some(DataType::Vec3) => {
                                let vec = extract_vec3(node, port_idx)
                                    .or_else(|| {
                                        port_def?.default.as_ref().and_then(|d| {
                                            if let DefaultValue::Vec3(v) = d {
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
                            }

                            _ => {
                                let v = find_input_value(node, port_idx)
                                    .map(|val| scalar_to_u32(val, dtype))
                                    .or_else(|| port_def?.default.as_ref().map(default_to_u32))
                                    .unwrap_or(0);
                                tape.inputs.push(v);
                            }
                        }
                    }

                    // ── Output slots ──────────────────────────────────────────
                    // Append register values to tape.outputs in ordinal order.
                    // output_base already points to tape.outputs.len() before this loop.
                    for (ordinal, _) in op_template.outputs.iter().enumerate() {
                        let reg = output_reg_map
                            .get(&(node.id, ordinal as u32))
                            .copied()
                            .expect("output_reg_map must have entry for every declared output");
                        tape.outputs.push(reg);
                    }
                }
            }

            let node_opcode_end = tape.opcodes.len() as u32;
            if node_opcode_end > node_opcode_start {
                tape.node_segments.push(NodeSegment {
                    node_id: node.id,
                    opcode_start: node_opcode_start,
                    opcode_end: node_opcode_end,
                });
            }
        }

        // Close final segment
        let total = tape.opcodes.len();
        if let Some(last_gpu) = seg_is_gpu {
            tape.segments
                .push(make_segment(last_gpu, seg_start as u32, total as u32));
        }

        tape
    }

    fn emit_virtual_input(
        node: &NodeInstance,
        tape: &mut Tape,
        output_reg_map: &std::collections::HashMap<(u32, u32), u32>,
        seg_start: &mut usize,
        seg_is_gpu: &mut Option<bool>,
    ) {
        // CopyMeshHandle is always CPU
        let next_idx = tape.opcodes.len();
        match seg_is_gpu {
            Some(true) => {
                tape.segments
                    .push(make_segment(true, *seg_start as u32, next_idx as u32));
                *seg_start = next_idx;
                *seg_is_gpu = Some(false);
            }
            None => {
                *seg_is_gpu = Some(false);
                *seg_start = next_idx;
            }
            _ => {}
        }

        tape.opcodes.push(OpCode::CopyMeshHandle as u32);
        tape.input_base.push(tape.inputs.len() as u32);
        tape.output_base.push(tape.outputs.len() as u32);

        // Input: mesh handle (baked u32)
        let mesh_handle = node
            .inputs
            .iter()
            .find(|iv| iv.port == 0)
            .and_then(|iv| iv.value.as_u64())
            .unwrap_or(0) as u32;
        tape.inputs.push(mesh_handle);

        // Output: the pre-assigned register for port ordinal 0
        let reg = output_reg_map
            .get(&(node.id, 0))
            .copied()
            .expect("output_reg_map must have entry for virtual input node output");
        tape.outputs.push(reg);
    }
}

fn make_segment(is_gpu: bool, start: u32, end: u32) -> ExecSegment {
    if is_gpu {
        ExecSegment::Gpu { range: start..end }
    } else {
        ExecSegment::Cpu { range: start..end }
    }
}

fn resolve_connection(
    graph: &Graph,
    to_node: u32,
    to_port: u32,
    output_reg_map: &std::collections::HashMap<(u32, u32), u32>,
) -> Option<u32> {
    graph
        .connections
        .iter()
        .find(|c| c.to_node == to_node && c.to_port == to_port)
        .and_then(|c| output_reg_map.get(&(c.from_node, c.from_port)).copied())
}

fn find_input_value(node: &NodeInstance, port: u32) -> Option<&JValue> {
    node.inputs
        .iter()
        .find(|iv| iv.port == port)
        .map(|iv| &iv.value)
}

fn scalar_to_u32(v: &JValue, dtype: Option<&DataType>) -> u32 {
    match dtype {
        Some(DataType::Float) => (v.as_f64().unwrap_or(0.0) as f32).to_bits(),
        Some(DataType::Int) => v.as_i64().unwrap_or(0) as u32,
        Some(DataType::Bool) => u32::from(v.as_bool().unwrap_or(false)),
        _ => 0,
    }
}

fn default_to_u32(def: &DefaultValue) -> u32 {
    match def {
        DefaultValue::Float(f) => f.to_bits(),
        DefaultValue::Int(i) => *i as u32,
        DefaultValue::Bool(b) => u32::from(*b),
        DefaultValue::Vec3(_) => 0,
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

fn extract_selection_indices(node: &NodeInstance, port: u32) -> Vec<u32> {
    find_input_value(node, port)
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|v| v.as_u64())
                .map(|x| x as u32)
                .collect()
        })
        .unwrap_or_default()
}
