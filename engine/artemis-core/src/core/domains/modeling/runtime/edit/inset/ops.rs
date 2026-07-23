use crate::core::domains::modeling::runtime::edit::inset::plans::{
    InsetPlanKey, apply_inset_plan_full, apply_inset_plan_positions_only, build_inset_plan,
    fingerprint_selection,
};
use crate::core::nodes::types::OpPlan;
use crate::core::runtime::executor::handler::OpFrame;
use crate::core::runtime::types::{SelectionValue, Tape};
use artemis_plugin_api::ObjectHandle;
use glam::Vec3A;

pub fn inset_handler(_: u32, op_idx: usize, tape: &Tape, frame: &mut OpFrame) {
    let ib = tape.input_base[op_idx] as usize;
    let ob = tape.output_base[op_idx] as usize;
    let node_id = tape.output_owner.get(ob).copied().unwrap_or(0);
    let out_reg = tape.outputs.get(ob).copied().unwrap_or(0) as usize;

    let sel_marker = tape.inputs.get(ib).copied().unwrap_or_default();
    let distance = f32::from_bits(tape.inputs.get(ib + 1).copied().unwrap_or(0x3f800000));

    let selection = match tape
        .owner_of_reg(sel_marker)
        .and_then(|producer_id| frame.runtime().node_selection(producer_id).cloned())
    {
        Some(s) => s,
        None => return,
    };

    // Inset is face-only.
    if selection.element_type != 2 {
        return;
    }

    let src_handle = selection.owner_mesh;

    let src_topology_version = {
        let src_mesh = match frame.resources().mesh_pool().get(src_handle) {
            Some(m) => m,
            None => return,
        };

        if selection.topo_version != src_mesh.topology_version() {
            return;
        }

        src_mesh.topology_version()
    };

    let selected_faces = selection.indices;
    let out_handle = frame.ensure_output_mesh_for_node(node_id, out_reg);
    let current_object_handle = frame.runtime().current_object_handle();

    if let Some(object_handle) = current_object_handle {
        if object_handle != ObjectHandle::default() {
            frame
                .runtime_mut()
                .set_display_mesh_for_object(object_handle, out_handle);
        }

        if let Some(gpu) = frame.ctx_mut().gpu.as_mut() {
            gpu.set_mesh_to_object(out_handle, object_handle);
        }
    }

    if selected_faces.is_empty() {
        let src_mesh = match frame.resources().mesh_pool().get(src_handle).cloned() {
            Some(m) => m,
            None => return,
        };

        let cpu_mesh = {
            let out_mesh = frame
                .resources_mut()
                .mesh_pool_mut()
                .get_mut(out_handle)
                .expect("out mesh missing");
            out_mesh.copy_from(&src_mesh);
            out_mesh.clone()
        };

        if let Some(gpu) = frame.ctx_mut().gpu.as_mut() {
            let _ = gpu.upload_cpu_mesh(out_handle, &cpu_mesh);
        }
        return;
    }

    let desired_key = InsetPlanKey {
        src_topology_version,
        selection_fingerprint: fingerprint_selection(&selected_faces),
    };

    let plan_valid = frame
        .runtime()
        .get_op_plan(node_id)
        .and_then(|p| p.as_inset())
        .map(|p| p.key == desired_key)
        .unwrap_or(false);

    let src_positions: Vec<Vec3A> = frame
        .resources()
        .mesh_pool()
        .get(src_handle)
        .map(|m| m.positions().to_vec())
        .unwrap_or_default();

    if plan_valid {
        let plan = frame.runtime_mut().take_op_plan(node_id);
        if let Some(plan) = plan {
            if let Some(inset_plan) = plan.as_inset() {
                if let Some(out_mesh) = frame.resources_mut().mesh_pool_mut().get_mut(out_handle) {
                    apply_inset_plan_positions_only(inset_plan, &src_positions, out_mesh, distance);
                }
            }
            frame.runtime_mut().set_op_plan(node_id, plan);
        }
    } else {
        let plan = {
            let src_mesh = frame.resources().mesh_pool().get(src_handle).unwrap();
            src_mesh.with_topology_mut(|topo| {
                topo.invalidate_caches();
                topo.ensure_topology_caches();
                topo.ensure_geom_caches(&src_positions);

                build_inset_plan(desired_key, topo, &selected_faces)
            })
        };

        let cpu_mesh = {
            let out_mesh = frame
                .resources_mut()
                .mesh_pool_mut()
                .get_mut(out_handle)
                .expect("out mesh missing");

            apply_inset_plan_full(&plan, &src_positions, out_mesh, distance);
            out_mesh.clone()
        };

        if let Some(gpu) = frame.ctx_mut().gpu.as_mut() {
            let _ = gpu.upload_cpu_mesh(out_handle, &cpu_mesh);
        }

        frame
            .runtime_mut()
            .set_op_plan(node_id, OpPlan::Inset(plan));
    }

    let out_topology_version = frame
        .resources()
        .mesh_pool()
        .get(out_handle)
        .map(|m| m.topology_version())
        .unwrap_or(src_topology_version);

    frame.runtime_mut().set_node_selection(
        node_id,
        SelectionValue {
            owner_mesh: out_handle,
            element_type: 2,
            topo_version: out_topology_version,
            indices: selected_faces,
        },
    );
}
