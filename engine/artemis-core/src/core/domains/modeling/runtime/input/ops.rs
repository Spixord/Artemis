use crate::core::runtime::executor::handler::OpFrame;
use crate::core::runtime::types::Tape;
use artemis_plugin_api::{MeshHandle, ObjectHandle, PortRuntimeValue};

pub fn source_proxy_handler(_: u32, op_idx: usize, tape: &Tape, frame: &mut OpFrame) {
    let output_base = tape.output_base[op_idx] as usize;
    let out_reg = tape.outputs.get(output_base).copied().unwrap_or(0);

    let source_node_id = tape
        .metadata
        .get(op_idx)
        .and_then(|m| m.as_ref())
        .and_then(|u| u.get("sourceNodeId"))
        .and_then(|h| h.as_u64())
        .unwrap_or(0) as u32;

    let object_handle = frame
        .runtime()
        .object_for_node(source_node_id)
        .unwrap_or_default();

    frame
        .runtime_mut()
        .set_current_object_handle(Some(object_handle));

    let Some(gpu) = frame.ctx().gpu.as_ref() else {
        return;
    };

    let mut mesh_indices = gpu.mesh_indices_for_object(object_handle);
    mesh_indices.sort_unstable();

    let Some(&mesh_idx) = mesh_indices.first() else {
        return;
    };

    let produced_mesh = MeshHandle(mesh_idx as u32);

    if object_handle != ObjectHandle::default() {
        frame
            .runtime_mut()
            .set_display_mesh_for_object(object_handle, produced_mesh);
    }

    frame
        .values_mut()
        .set(out_reg as usize, PortRuntimeValue::Mesh(produced_mesh));
}
