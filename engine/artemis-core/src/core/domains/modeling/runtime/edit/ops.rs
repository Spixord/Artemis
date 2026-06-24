use crate::core::domains::modeling::runtime::edit::plans::{
    DIR_CUSTOM_AXIS, ExtrudePlanKey, apply_plan_full, apply_plan_positions_only, build_edge_plan,
    build_individual_plan, build_region_plan, build_vertex_plan,
};
use crate::core::nodes::types::OpPlan;
use crate::core::runtime::executor::handler::OpFrame;
use crate::core::runtime::types::{SelectionValue, Tape};
use artemis_plugin_api::ObjectHandle;
use glam::Vec3A;

fn fnv1a_u32_slice(data: &[u32]) -> u64 {
    let mut h: u64 = 14_695_981_039_346_656_037;
    for &v in data {
        for b in v.to_le_bytes() {
            h ^= b as u64;
            h = h.wrapping_mul(1_099_511_628_211);
        }
    }
    h
}

fn make_key(
    src_topology_version: u32,
    selected_elements: &[u32],
    element_type: u8,
    dir_mode: u32,
    individual_faces: bool,
    create_caps: bool,
    custom_axis: Vec3A,
) -> ExtrudePlanKey {
    let mut sorted = selected_elements.to_vec();
    sorted.sort_unstable();
    let selection_fingerprint = fnv1a_u32_slice(&sorted);

    let custom_axis_bits = if dir_mode == DIR_CUSTOM_AXIS {
        [
            custom_axis.x.to_bits(),
            custom_axis.y.to_bits(),
            custom_axis.z.to_bits(),
        ]
    } else {
        [0, 0, 0]
    };

    ExtrudePlanKey {
        src_topology_version,
        selection_fingerprint,
        element_type,
        dir_mode: dir_mode as u8,
        individual_faces,
        create_caps,
        custom_axis_bits,
    }
}

pub fn extrude_handler(_: u32, op_idx: usize, tape: &Tape, frame: &mut OpFrame) {
    let ib = tape.input_base[op_idx] as usize;
    let ob = tape.output_base[op_idx] as usize;
    let node_id = tape.output_owner.get(ob).copied().unwrap_or(0);
    let out_reg = tape.outputs.get(ob).copied().unwrap_or(0) as usize;

    let sel_marker = tape.inputs.get(ib).copied().unwrap_or_default();
    let distance = f32::from_bits(tape.inputs.get(ib + 1).copied().unwrap_or(0x3f800000));
    let dir_mode = tape.inputs.get(ib + 2).copied().unwrap_or(0);
    let ax = f32::from_bits(tape.inputs.get(ib + 3).copied().unwrap_or(0));
    let ay = f32::from_bits(tape.inputs.get(ib + 4).copied().unwrap_or(0x3f800000));
    let az = f32::from_bits(tape.inputs.get(ib + 5).copied().unwrap_or(0));
    let custom_axis = Vec3A::new(ax, ay, az);
    let create_caps = tape.inputs.get(ib + 6).copied().unwrap_or(1) != 0;
    let individual_faces = tape.inputs.get(ib + 7).copied().unwrap_or(0) != 0;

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

    let desired_key = make_key(
        src_topology_version,
        &selected_elements,
        elem_type,
        dir_mode,
        individual_faces,
        create_caps,
        custom_axis,
    );

    let plan_valid = frame
        .runtime()
        .get_op_plan(node_id)
        .and_then(|p| p.as_extrude())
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
            let OpPlan::Extrude(ref extrude_plan) = plan;
            if let Some(out_mesh) = frame.resources_mut().mesh_pool_mut().get_mut(out_handle) {
                apply_plan_positions_only(extrude_plan, &src_positions, out_mesh, distance);
            }
            frame.runtime_mut().set_op_plan(node_id, plan);
        }
    } else {
        let face_normals: Vec<Vec3A> = {
            let src_mesh = frame.resources().mesh_pool().get(src_handle).unwrap();
            src_mesh.with_topology_mut(|topo| {
                topo.ensure_geom_caches(src_mesh.positions());
                topo.face_normals()
                    .map(|ns| ns.to_vec())
                    .unwrap_or_default()
            })
        };

        let (src_loops, src_face_counts) = {
            let src_mesh = frame.resources().mesh_pool().get(src_handle).unwrap();
            (src_mesh.loops().to_vec(), src_mesh.face_counts().to_vec())
        };

        let plan = match elem_type {
            0 => build_vertex_plan(
                desired_key,
                &src_positions,
                &src_loops,
                &src_face_counts,
                &face_normals,
                &selected_elements,
                dir_mode,
                custom_axis,
            ),

            1 => {
                let edge_pairs: Vec<u32> = frame
                    .resources()
                    .mesh_pool()
                    .get(src_handle)
                    .map(|m| m.with_topology(|t| t.edge_pairs().to_vec()))
                    .unwrap_or_default();

                build_edge_plan(
                    desired_key,
                    &src_positions,
                    &src_loops,
                    &src_face_counts,
                    &face_normals,
                    &edge_pairs,
                    &selected_elements,
                    dir_mode,
                    custom_axis,
                )
            }

            _ => {
                if individual_faces {
                    build_individual_plan(
                        desired_key,
                        &src_positions,
                        &src_loops,
                        &src_face_counts,
                        &face_normals,
                        &selected_elements,
                        dir_mode,
                        custom_axis,
                        create_caps,
                    )
                } else {
                    build_region_plan(
                        desired_key,
                        &src_positions,
                        &src_loops,
                        &src_face_counts,
                        &face_normals,
                        &selected_elements,
                        dir_mode,
                        custom_axis,
                        create_caps,
                    )
                }
            }
        };

        let cpu_mesh = {
            let out_mesh = frame
                .resources_mut()
                .mesh_pool_mut()
                .get_mut(out_handle)
                .expect("out mesh missing");
            apply_plan_full(&plan, &src_positions, out_mesh, distance);
            out_mesh.clone()
        };

        if let Some(gpu) = frame.ctx_mut().gpu.as_mut() {
            let _ = gpu.upload_cpu_mesh(out_handle, &cpu_mesh);
        }

        frame
            .runtime_mut()
            .set_op_plan(node_id, OpPlan::Extrude(plan));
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
