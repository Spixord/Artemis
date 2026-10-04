use crate::core::runtime::executor::handler::OpFrame;
use crate::core::runtime::types::Tape;
use artemis_plugin_api::{NodeHandle, PortRuntimeValue};

pub fn source_proxy_handler(_: u32, op_idx: usize, tape: &Tape, frame: &mut OpFrame) {
    let output_base = tape.output_base[op_idx] as usize;

    let out_reg = tape.outputs.get(output_base).copied().unwrap_or(0);

    let source_node_id = tape
        .metadata
        .get(op_idx)
        .and_then(|m| m.as_ref())
        .and_then(|u| u.get("sourceNodeId"))
        .and_then(|h| h.as_u64())
        .map(|id| NodeHandle(id as u32))
        .unwrap_or_default();

    let object_handle = frame
        .runtime()
        .scene_entities()
        .object_for_node(source_node_id)
        .unwrap_or_default();

    frame
        .runtime_mut()
        .set_current_object_handle(Some(object_handle));

    let produced_mesh = {
        let runtime = frame.runtime();

        let Some(meshes) = runtime.scene_entities().meshes(object_handle) else {
            return;
        };

        let Some(&mesh_handle) = meshes.first() else {
            return;
        };

        mesh_handle
    };

    frame.write_value(out_reg as usize, PortRuntimeValue::Mesh(produced_mesh));
}
