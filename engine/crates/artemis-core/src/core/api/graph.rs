use crate::core::engine::ArtemisCore;
use crate::core::error::ArtemisError;
use crate::core::registry::OP_REGISTRY;
use crate::core::runtime::frame::{GraphFrame, PickResult};
use crate::core::runtime::graph::compiler::Compiler;
use crate::core::runtime::graph::error::CompilerError;
use crate::core::runtime::graph::types::Graph;
use crate::core::runtime::types::{
    ExecutionContext, ExecutionResources, ExecutionRuntimeState, RenderCommand, SelectionValue,
};
use artemis_shared::handles::ObjectHandle;
use artemis_shared::port::PortDataType;
use serde_json::Value;

pub fn compile_graph(engine: &mut ArtemisCore, graph_json: &str) -> Result<(), ArtemisError> {
    let graph: Graph = serde_json::from_str(graph_json).map_err(CompilerError::from)?;

    let compile_output = Compiler::compile(&graph, Some(engine.plugins()))?;

    let execution = engine.execution_mut();

    execution.replace_compiled_artifacts(compile_output.tape, compile_output.patch_map);

    if let Some(scopes) = &graph.scopes {
        let node_scopes = graph
            .nodes
            .iter()
            .map(|node| (node.id, node.scope))
            .collect();

        execution
            .runtime_mut()
            .scene_entities_mut()
            .sync_graph_scopes(scopes, node_scopes);
    }

    Ok(())
}

pub fn patch_node_value(
    engine: &mut ArtemisCore,
    node_id: u32,
    port: u32,
    value_json: &str,
) -> bool {
    let jv: Value = match serde_json::from_str(value_json) {
        Ok(v) => v,
        Err(_) => return false,
    };

    let state = engine.execution_mut();
    let (_, tape_slot, patch_slot, _) = state.split_mut();

    let entry = match patch_slot.get(&(node_id, port)).copied() {
        Some(e) => e,
        None => return false,
    };

    let tape = match tape_slot.as_mut() {
        Some(t) => t,
        None => return false,
    };

    if entry.slot + entry.width() > tape.inputs.len() {
        return false;
    }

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
            if arr.len() < 3 {
                return false;
            }
            for i in 0..3 {
                tape.inputs[entry.slot + i] = (arr[i].as_f64().unwrap_or(0.0) as f32).to_bits();
            }
        }
        PortDataType::String | PortDataType::File => {
            let bytes = jv.as_str().unwrap_or("").as_bytes();
            let old_offset = tape.inputs[entry.slot] as usize;
            let old_len = tape.inputs[entry.slot + 1] as usize;

            // Reuse the existing bytes when the new string fits, so typing does not grow `constants`.
            let offset = if bytes.len() <= old_len && old_offset + old_len <= tape.constants.len() {
                tape.constants[old_offset..old_offset + bytes.len()].copy_from_slice(bytes);
                old_offset as u32
            } else {
                let offset = tape.constants.len() as u32;
                tape.constants.extend_from_slice(bytes);
                offset
            };

            tape.inputs[entry.slot] = offset;
            tape.inputs[entry.slot + 1] = bytes.len() as u32;
        }
        _ => return false,
    }

    true
}

pub fn run_tape(engine: &mut ArtemisCore) -> Result<GraphFrame, ArtemisError> {
    let commands = {
        let (execution, plugins) = engine.execution_and_plugins();
        let (resources, tape_slot, _, runtime) = execution.split_mut();

        let tape = tape_slot.as_ref().ok_or(ArtemisError::NoCompiledTape)?;

        let mut ctx = ExecutionContext::default();

        tape.run(resources, runtime, &mut ctx, &OP_REGISTRY, Some(plugins))?;

        ctx.into_render_commands()
    };

    Ok(take_graph_frame(engine, commands))
}

/// Drains everything the renderer needs. Also callable with no commands
/// after scene-only changes (outliner edits, transforms).
pub fn take_graph_frame(engine: &mut ArtemisCore, commands: Vec<RenderCommand>) -> GraphFrame {
    let (resources, _, _, runtime) = engine.execution_mut().split_mut();

    let mesh_uploads = resources.take_mesh_uploads();
    let force = mesh_uploads.iter().any(|upload| upload.indices.is_some());
    let scene = runtime.take_scene_update(resources.mesh_pool(), force);

    GraphFrame {
        mesh_uploads,
        scene,
        commands,
    }
}

pub fn commit_pick_result(engine: &mut ArtemisCore, result: PickResult) -> bool {
    let (resources, _, _, runtime) = engine.execution_mut().split_mut();

    if !selection_is_current(
        resources,
        runtime,
        result.node_id,
        &result.selection,
        result.display_revision,
        result.object_handle,
    ) {
        return false;
    }

    let mut selection = result.selection;
    selection.indices = result.indices;
    selection.element_type = result.element_type;
    runtime.set_node_selection(result.node_id, selection);

    true
}

fn selection_is_current(
    resources: &ExecutionResources,
    runtime: &ExecutionRuntimeState,
    node_id: u32,
    selection: &SelectionValue,
    display_revision: u64,
    object_handle: ObjectHandle,
) -> bool {
    if selection.owner_mesh.0 == u32::MAX {
        return false;
    }

    if runtime.display_revision() != display_revision
        || runtime.current_object_handle() != Some(object_handle)
    {
        return false;
    }

    if runtime.scene_entities().display_mesh(object_handle) != Some(selection.owner_mesh) {
        return false;
    }

    // The command must still refer to the selection state from which it was
    // generated. This also prevents an older asynchronous result from
    // overwriting a selection already committed by a newer result.
    let Some(current_selection) = runtime.node_selection(node_id) else {
        return false;
    };

    if current_selection.owner_mesh != selection.owner_mesh
        || current_selection.element_type != selection.element_type
        || current_selection.topo_version != selection.topo_version
        || current_selection.indices != selection.indices
    {
        return false;
    }

    resources
        .mesh_pool()
        .get(selection.owner_mesh)
        .is_some_and(|mesh| mesh.topology_version() == selection.topo_version)
}
