use crate::core::domains::modeling::runtime::edit::bevel::plans::{
    BevelPlanKey, apply_bevel_plan_full, apply_bevel_plan_positions_only, build_face_bevel_plan,
};
use crate::core::domains::modeling::runtime::edit::utils::fnv1a_u32_slice;
use crate::core::nodes::types::OpPlan;
use crate::core::runtime::executor::handler::OpFrame;
use crate::core::runtime::types::{SelectionValue, Tape};
use artemis_plugin_api::ObjectHandle;
use glam::Vec3A;

pub fn bevel_handler(_: u32, op_idx: usize, tape: &Tape, frame: &mut OpFrame) {
    let ib = tape.input_base[op_idx] as usize;
    let ob = tape.output_base[op_idx] as usize;
    let node_id = tape.output_owner.get(ob).copied().unwrap_or(0);
    let out_reg = tape.outputs.get(ob).copied().unwrap_or(0) as usize;

    let sel_marker = tape.inputs.get(ib).copied().unwrap_or_default();
    let amount = f32::from_bits(tape.inputs.get(ib + 1).copied().unwrap_or(0x3dcccccd));
    let segments = tape.inputs.get(ib + 2).copied().unwrap_or(1).max(1);
    let profile = f32::from_bits(tape.inputs.get(ib + 3).copied().unwrap_or(0x3f000000));
    let clamp_overlap = tape.inputs.get(ib + 4).copied().unwrap_or(1) != 0;

    let selection = match tape
        .owner_of_reg(sel_marker)
        .and_then(|producer_id| frame.runtime().node_selection(producer_id).cloned())
    {
        Some(s) => s,
        None => return,
    };

    let elem_type = selection.element_type;
    if elem_type > 2 {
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

    let selected_elements = selection.indices;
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

    if selected_elements.is_empty() {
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

    let mut sorted = selected_elements.clone();
    sorted.sort_unstable();
    let selection_fingerprint = fnv1a_u32_slice(&sorted);

    let desired_key = BevelPlanKey {
        src_topology_version,
        selection_fingerprint,
        element_type: elem_type,
        clamp_overlap,
        segments,
    };

    let plan_valid = frame
        .runtime()
        .get_op_plan(node_id)
        .and_then(|p| p.as_bevel())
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
            if let Some(bevel_plan) = plan.as_bevel() {
                if let Some(out_mesh) = frame.resources_mut().mesh_pool_mut().get_mut(out_handle) {
                    apply_bevel_plan_positions_only(
                        bevel_plan,
                        &src_positions,
                        out_mesh,
                        amount,
                        clamp_overlap,
                        profile,
                    );
                }
            }
            frame.runtime_mut().set_op_plan(node_id, plan);
        }
    } else {
        let plan = {
            let src_mesh = frame.resources().mesh_pool().get(src_handle).unwrap();
            src_mesh.with_topology_mut(|topo| {
                topo.ensure_topology_caches();
                topo.ensure_geom_caches(&src_positions);

                build_face_bevel_plan(
                    desired_key,
                    topo,
                    &src_positions,
                    &selected_elements,
                    segments,
                )
            })
        };

        let cpu_mesh = {
            let out_mesh = frame
                .resources_mut()
                .mesh_pool_mut()
                .get_mut(out_handle)
                .expect("out mesh missing");
            apply_bevel_plan_full(
                &plan,
                &src_positions,
                out_mesh,
                amount,
                clamp_overlap,
                profile,
            );
            out_mesh.clone()
        };

        if let Some(gpu) = frame.ctx_mut().gpu.as_mut() {
            let _ = gpu.upload_cpu_mesh(out_handle, &cpu_mesh);
        }

        frame
            .runtime_mut()
            .set_op_plan(node_id, OpPlan::Bevel(plan));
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
            element_type: elem_type,
            topo_version: out_topology_version,
            indices: selected_elements,
        },
    );
}
