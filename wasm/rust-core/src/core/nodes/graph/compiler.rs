use crate::core::nodes::graph::types::{Compiler, Graph};
use crate::core::nodes::types::{DataType, DefaultValue, ExecSegment, Tape};
use crate::core::registry::CORE_REGISTRY;
use serde_json::Value as JValue;

impl Compiler {
    pub fn compile(graph: &Graph) -> Tape {
        let mut tape = Tape {
            opcodes: Vec::new(),
            input_base: Vec::new(),
            output_base: Vec::new(),
            inputs: Vec::new(),
            outputs: Vec::new(),
            segments: Vec::new(),
        };

        let registry = &*CORE_REGISTRY;

        // segmentation state
        let mut seg_start: usize = 0;
        let mut seg_is_gpu: Option<bool> = None;

        // Iterate nodes in (already-provided) order
        for node in &graph.nodes {
            // Resolve node definition
            let node_def = match registry.get_node(node.def_id) {
                Some(d) => d,
                None => {
                    eprintln!("Warning: Node def {:?} not found", node.def_id);
                    continue;
                }
            };

            // Each NodeDef has a lowering array of OpTemplate entries
            for op_template in node_def.lowering.iter() {
                // Determine whether this opcode should be GPU (has a shader) or CPU
                let is_gpu = registry.get_shader(op_template.op).is_some();

                // If segment kind changed, close previous segment and start a new one
                let next_opcode_index = tape.opcodes.len();
                if let Some(prev_gpu) = seg_is_gpu {
                    if prev_gpu != is_gpu {
                        // close previous segment [seg_start, next_opcode_index)
                        if prev_gpu {
                            tape.segments.push(ExecSegment::Gpu {
                                range: (seg_start as u32)..(next_opcode_index as u32),
                            });
                        } else {
                            tape.segments.push(ExecSegment::Cpu {
                                range: (seg_start as u32)..(next_opcode_index as u32),
                            });
                        }
                        seg_start = next_opcode_index;
                        seg_is_gpu = Some(is_gpu);
                    }
                } else {
                    // first opcode
                    seg_is_gpu = Some(is_gpu);
                    seg_start = next_opcode_index;
                }

                // Emit the opcode
                tape.opcodes.push(op_template.op as u32);

                // Record base offsets for this opcode
                tape.input_base.push(tape.inputs.len() as u32);
                tape.output_base.push(tape.outputs.len() as u32);

                // For each declared input port index in the op template:
                for &port_idx_u32 in op_template.inputs.iter() {
                    let port_idx = port_idx_u32 as usize;
                    // 1) Try to find explicit input value in runtime node (graph node)
                    let mut pushed = false;

                    for inval in node.inputs.iter() {
                        if inval.port as usize == port_idx {
                            let dtype = node_def
                                .signature
                                .inputs
                                .get(port_idx)
                                .map(|p| p.data_type.clone());

                            let v = value_to_u32(&inval.value, dtype.as_ref());
                            tape.inputs.push(v);
                            pushed = true;
                            break;
                        }
                    }

                    if pushed {
                        continue;
                    }

                    // 2) Fallback: schema default on the node_def signature
                    if let Some(port_def) = node_def.signature.inputs.get(port_idx) {
                        if let Some(defv) = &port_def.default {
                            let v = default_value_to_u32(defv, &port_def.data_type);
                            tape.inputs.push(v);
                            continue;
                        }
                    }

                    // 3) Final fallback zero
                    tape.inputs.push(0);
                }

                // For each declared output port index: allocate a new virtual register
                for _ in op_template.outputs.iter() {
                    let new_vreg = tape.outputs.len() as u32;
                    tape.outputs.push(new_vreg);
                }
            }
        }

        // Close final segment
        let total_opcount = tape.opcodes.len();
        if let Some(prev_gpu) = seg_is_gpu {
            if prev_gpu {
                tape.segments.push(ExecSegment::Gpu {
                    range: (seg_start as u32)..(total_opcount as u32),
                });
            } else {
                tape.segments.push(ExecSegment::Cpu {
                    range: (seg_start as u32)..(total_opcount as u32),
                });
            }
        } else {
            // no opcodes at all: keep empty segments
        }

        tape
    }
}

// Helper: convert runtime JSON value -> u32 machine word, using optional expected dtype
fn value_to_u32(v: &JValue, dtype: Option<&DataType>) -> u32 {
    match dtype {
        Some(DataType::Float) => {
            let f = v.as_f64().unwrap_or(0.0) as f32;
            f.to_bits()
        }
        Some(DataType::Int) => v.as_i64().unwrap_or(0) as u32,
        Some(DataType::Bool) => {
            if v.as_bool().unwrap_or(false) {
                1
            } else {
                0
            }
        }
        // For composite types (Vec3, Mat4, Mesh, Texture) we currently emit 0 placeholder.
        // Extend here to pack multiple slots or use buffer handles as needed.
        _ => 0,
    }
}

// Helper: convert schema DefaultValue -> u32 machine word (scalars only)
fn default_value_to_u32(def: &DefaultValue, dtype: &DataType) -> u32 {
    match (def, dtype) {
        (DefaultValue::Float(f), DataType::Float) => f.to_bits(),
        (DefaultValue::Int(i), DataType::Int) => *i as u32,
        (DefaultValue::Bool(b), DataType::Bool) => {
            if *b {
                1
            } else {
                0
            }
        }
        // Vec3, Mat4 etc. are placeholders for now
        _ => 0,
    }
}
