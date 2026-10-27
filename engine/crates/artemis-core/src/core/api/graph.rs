use crate::core::error::ArtemisError;
use crate::core::nodes::render::error::RenderError;
use crate::core::nodes::render::states::render::RenderState;
use crate::core::registry::OP_REGISTRY;
use crate::core::runtime::error::GraphError;
use crate::core::runtime::graph::types::{Compiler, Graph};
use crate::core::runtime::types::ExecutionContext;
use crate::state::{EXECUTION_STATE, PLUGIN_REGISTRY, RENDER_STATE};
use artemis_shared::port::PortDataType;
use serde_json::Value;

pub fn compile_graph(graph_json: &str) -> Result<(), ArtemisError> {
    let graph: Graph = serde_json::from_str(graph_json).map_err(GraphError::from)?;

    let (tape, patch_map) = PLUGIN_REGISTRY.with(|r| {
        let plugin_registry = r.borrow();
        Compiler::compile(&graph, plugin_registry.as_ref())
    });

    EXECUTION_STATE.with(|state| {
        let mut state = state.borrow_mut();

        let (_, tape_slot, patch_slot, runtime) = state.split_mut();

        *tape_slot = Some(tape);
        *patch_slot = patch_map;

        if let Some(scopes) = &graph.scopes {
            let node_scopes = graph
                .nodes
                .iter()
                .map(|node| (node.id, node.scope))
                .collect();

            runtime
                .borrow_mut()
                .scene_entities_mut()
                .sync_graph_scopes(scopes, node_scopes);
        }
    });

    Ok(())
}

pub fn patch_node_value(node_id: u32, port: u32, value_json: &str) -> bool {
    let jv: Value = match serde_json::from_str(value_json) {
        Ok(v) => v,
        Err(_) => return false,
    };

    EXECUTION_STATE.with(|state| {
        let mut state = state.borrow_mut();
        let (_, tape_slot, patch_slot, _) = state.split_mut();

        let entry = match patch_slot.get(&(node_id, port)).copied() {
            Some(e) => e,
            None => return false,
        };

        if entry.needs_recompile {
            return false;
        }

        let tape = match tape_slot.as_mut() {
            Some(t) => t,
            None => return false,
        };

        match entry.dtype {
            PortDataType::Float => {
                tape.inputs[entry.slot] = (jv.as_f64().unwrap_or(0.0) as f32).to_bits();
            }
            PortDataType::Int => {
                tape.inputs[entry.slot] = jv.as_i64().unwrap_or(0) as u32;
            }
            PortDataType::Bool => {
                tape.inputs[entry.slot] = u32::from(jv.as_bool().unwrap_or(false));
            }
            PortDataType::Vec3 => {
                let Some(arr) = jv.as_array() else {
                    return false;
                };
                if arr.len() < 3 || entry.slot + 2 >= tape.inputs.len() {
                    return false;
                }
                tape.inputs[entry.slot] = (arr[0].as_f64().unwrap_or(0.0) as f32).to_bits();
                tape.inputs[entry.slot + 1] = (arr[1].as_f64().unwrap_or(0.0) as f32).to_bits();
                tape.inputs[entry.slot + 2] = (arr[2].as_f64().unwrap_or(0.0) as f32).to_bits();
            }
            PortDataType::String | PortDataType::File => {
                let s = jv.as_str().unwrap_or("");
                let bytes = s.as_bytes();

                let offset = tape.constants.len() as u32;
                tape.constants.extend_from_slice(bytes);

                if entry.slot + 1 >= tape.inputs.len() {
                    return false;
                }

                tape.inputs[entry.slot] = offset;
                tape.inputs[entry.slot + 1] = bytes.len() as u32;
            }
            _ => return false,
        }

        true
    })
}

pub fn run_tape(viewport_id: u32) -> Result<(), ArtemisError> {
    let gpu_ptr: *mut RenderState = RENDER_STATE.with(|ctx| {
        ctx.borrow_mut()
            .as_mut()
            .map(|g| g as *mut RenderState)
            .unwrap_or(std::ptr::null_mut())
    });

    if gpu_ptr.is_null() {
        return Err(RenderError::RenderStateUnavailable.into());
    }

    let gpu_ref: &mut RenderState = unsafe { &mut *gpu_ptr };

    EXECUTION_STATE.with(|state| {
        let mut state = state.borrow_mut();
        let (resources, tape_slot, _, runtime) = state.split_mut();

        let tape = tape_slot.as_ref().ok_or(ArtemisError::NoCompiledTape)?;

        let mut exec_ctx = ExecutionContext {
            render_state: Some(gpu_ref),
        };

        let run_result = PLUGIN_REGISTRY.with(|r| {
            let plugin_registry = r.borrow();

            tape.run(
                viewport_id,
                resources,
                runtime.clone(),
                &mut exec_ctx,
                &OP_REGISTRY,
                plugin_registry.as_ref(),
            )
        });

        run_result?;

        Ok(())
    })
}
