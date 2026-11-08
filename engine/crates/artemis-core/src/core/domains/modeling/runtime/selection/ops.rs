use crate::core::runtime::executor::handler::OpFrame;
use crate::core::runtime::types::{RenderCommand, SelectionValue, Tape};
use artemis_plugin_api::{NodeHandle, PortRuntimeValue};

pub fn selection_group_handler(op_idx: usize, tape: &Tape, frame: &mut OpFrame<'_>) {
    let input_base = tape.input_base[op_idx] as usize;
    let output_base = tape.output_base[op_idx] as usize;

    let node_id = tape.output_owner.get(output_base).copied().unwrap_or(0);

    let view = match tape.view_semantics.get(&node_id).copied() {
        Some(view) => view,
        None => return,
    };

    let mesh_register = tape.inputs.get(input_base).copied().unwrap_or_default() as usize;

    let query_mode = tape.inputs.get(input_base + 1).copied().unwrap_or(0);

    let element_type = tape.inputs.get(input_base + 2).copied().unwrap_or(2) as u8;

    let mesh_handle = match frame.resources().values().get(mesh_register) {
        Some(PortRuntimeValue::Mesh(handle)) => *handle,
        _ => return,
    };

    let topology_version = frame
        .resources()
        .mesh_pool()
        .get(mesh_handle)
        .map(|mesh| mesh.topology_version())
        .unwrap_or(0);

    let node_handle = NodeHandle(node_id);

    let current_object_handle = frame.runtime().current_object_handle().unwrap_or_default();

    let is_display = frame.runtime().display_node() == Some(node_handle);

    let mut indices = frame
        .runtime()
        .node_selection(node_id)
        .filter(|selection| selection.element_type == element_type)
        .map(|selection| selection.indices.clone())
        .unwrap_or_default();

    // Query mode 0 is interactive selection.
    if query_mode == 0 {
        if !view.pickable {
            return;
        }

        let selection = SelectionValue {
            owner_mesh: mesh_handle,
            element_type,
            topo_version: topology_version,
            indices: indices.clone(),
        };

        // A non-display node may retain CPU selection state, but it must
        // not dispatch viewport interaction.
        if !is_display {
            frame.runtime_mut().set_node_selection(node_id, selection);

            return;
        }

        // Box picking is represented as a request to the renderer.
        // It is not executed from the VM handler.
        if let Some(box_pick) = frame.runtime_mut().take_pending_box_pick() {
            let display_revision = frame.runtime().display_revision();

            frame
                .ctx_mut()
                .push_render_command(RenderCommand::DispatchBoxPick {
                    node_id,
                    selection,
                    display_revision,
                    object_handle: current_object_handle,
                    x0: box_pick.x0 as f64,
                    y0: box_pick.y0 as f64,
                    x1: box_pick.x1 as f64,
                    y1: box_pick.y1 as f64,
                    additive: box_pick.additive,
                });

            return;
        }

        // Pixel picking is also deferred to the renderer.
        if let Some(pick) = frame.runtime_mut().take_pending_selection_pick() {
            let display_revision = frame.runtime().display_revision();

            frame
                .ctx_mut()
                .push_render_command(RenderCommand::DispatchPixelPick {
                    node_id,
                    selection,
                    display_revision,
                    object_handle: current_object_handle,
                    pixel_x: pick.pixel_x as f64,
                    pixel_y: pick.pixel_y as f64,
                    additive: pick.additive,
                });

            return;
        }
    }

    // Query mode 2 retains the existing selection.
    // Query mode 3 clears it.
    match query_mode {
        2 => {}

        3 => {
            indices.clear();
        }

        _ => {}
    }

    if is_display {
        frame
            .ctx_mut()
            .push_render_command(RenderCommand::ApplyOverlaySelection {
                mesh_handle,
                mode: element_type,
                indices: indices.clone(),
            });
    }

    let selection = SelectionValue {
        owner_mesh: mesh_handle,
        element_type,
        topo_version: topology_version,
        indices,
    };

    frame.runtime_mut().set_node_selection(node_id, selection);
}
