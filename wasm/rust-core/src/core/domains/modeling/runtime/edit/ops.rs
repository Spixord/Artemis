use crate::core::domains::modeling::runtime::edit::plans::{
    DIR_CUSTOM_AXIS, DIR_FACE_NORMAL, ExtrudePlanKey, apply_plan_full, apply_plan_positions_only,
    build_individual_plan, build_region_plan,
};
use crate::core::nodes::types::{OpPlan, SEL_CONNECTED_SENTINEL};
use crate::core::runtime::executor::handler::OpFrame;
use crate::core::runtime::types::Tape;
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
    selected_faces: &[u32],
    dir_mode: u32,
    individual_faces: bool,
    create_caps: bool,
    custom_axis: Vec3A,
) -> ExtrudePlanKey {
    // Sort before fingerprinting so {3,1,2} and {1,2,3} produce the same key.
    let mut sorted = selected_faces.to_vec();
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
        dir_mode: dir_mode as u8,
        individual_faces,
        create_caps,
        custom_axis_bits,
    }
}

pub fn extrude_handler(op_idx: usize, tape: &Tape, frame: &mut OpFrame) {
    let ib = tape.input_base[op_idx] as usize;
    let ob = tape.output_base[op_idx] as usize;
    let node_id = tape.output_owner.get(ob).copied().unwrap_or(0);
    let out_reg = tape.outputs.get(ob).copied().unwrap_or(0) as usize;

    let src_reg = tape.inputs.get(ib).copied().unwrap_or(0) as usize;
    let sel_marker = tape.inputs.get(ib + 1).copied().unwrap_or(0);
    let sel_ref = tape.inputs.get(ib + 2).copied().unwrap_or(0);
    let distance = f32::from_bits(tape.inputs.get(ib + 3).copied().unwrap_or(0x3f800000));
    let dir_mode = tape.inputs.get(ib + 4).copied().unwrap_or(DIR_FACE_NORMAL);
    let ax = f32::from_bits(tape.inputs.get(ib + 5).copied().unwrap_or(0));
    let ay = f32::from_bits(tape.inputs.get(ib + 6).copied().unwrap_or(0x3f800000));
    let az = f32::from_bits(tape.inputs.get(ib + 7).copied().unwrap_or(0));
    let custom_axis = Vec3A::new(ax, ay, az);
    let create_caps = tape.inputs.get(ib + 8).copied().unwrap_or(1) != 0;
    let individual_faces = tape.inputs.get(ib + 9).copied().unwrap_or(0) != 0;

    let selected_faces: Vec<u32> = if sel_marker == SEL_CONNECTED_SENTINEL {
        frame
            .runtime()
            .selection(sel_ref)
            .cloned()
            .unwrap_or_default()
    } else {
        let byte_offset = sel_marker as usize;
        let count = sel_ref as usize;
        if byte_offset + count * 4 <= tape.constants.len() {
            tape.constants[byte_offset..byte_offset + count * 4]
                .chunks_exact(4)
                .map(|b| u32::from_le_bytes(b.try_into().unwrap()))
                .collect()
        } else {
            vec![]
        }
    };

    if selected_faces.is_empty() {
        if let Some(h) = frame.resources().values().resolve_mesh(src_reg) {
            frame.resources_mut().values_mut().set_handle(out_reg, h);
        }
        return;
    }

    let src_handle = match frame.resources().values().resolve_mesh(src_reg) {
        Some(h) => h,
        None => return,
    };

    // ── Compute desired plan key ──────────────────────────────────────────────
    let (desired_key, _) = {
        let src_mesh = match frame.resources().mesh_pool().get(src_handle) {
            Some(m) => m,
            None => return,
        };
        let tv = src_mesh.topology_version();
        let key = make_key(
            tv,
            &selected_faces,
            dir_mode,
            individual_faces,
            create_caps,
            custom_axis,
        );
        (key, tv)
    };

    let plan_valid = frame
        .runtime()
        .get_op_plan(node_id)
        .and_then(|p| p.as_extrude())
        .map(|p| p.key == desired_key)
        .unwrap_or(false);

    let src_handle = match frame.resources().values().resolve_mesh(src_reg) {
        Some(h) => h,
        None => return,
    };

    // Commit in-place to the same live mesh.
    frame
        .resources_mut()
        .values_mut()
        .set_handle(out_reg, src_handle);
    let out_handle = src_handle;

    let src_positions: Vec<Vec3A> = frame
        .resources()
        .mesh_pool()
        .get(src_handle)
        .map(|m| m.positions().to_vec())
        .unwrap_or_default();

    if plan_valid {
        if let Some(plan) = frame.runtime_mut().take_op_plan(node_id) {
            if let OpPlan::Extrude(plan) = &plan {
                if let Some(out_mesh) = frame.resources_mut().mesh_pool_mut().get_mut(out_handle) {
                    apply_plan_positions_only(plan, &src_positions, out_mesh, distance);
                }

                // frame
                //     .runtime_mut()
                //     .set_selection(out_reg, plan.cap_face_ids.clone());
            }
            frame.runtime_mut().set_op_plan(node_id, plan);
        }
    } else {
        // Build face normals from source mesh - required for FaceNormal / VertexNormal modes
        let face_normals: Vec<Vec3A> = {
            let src_mesh = frame.resources().mesh_pool().get(src_handle).unwrap();
            src_mesh.with_topology_mut(|topo| {
                topo.ensure_geom_caches(src_mesh.positions());
                topo.face_normals()
                    .map(|ns| ns.to_vec())
                    .unwrap_or_default()
            })
        };

        let src_loops: Vec<u32>;
        let src_face_counts: Vec<u32>;
        {
            let src_mesh = frame.resources().mesh_pool().get(src_handle).unwrap();
            src_loops = src_mesh.loops().to_vec();
            src_face_counts = src_mesh.face_counts().to_vec();
        }

        let plan = if individual_faces {
            build_individual_plan(
                desired_key,
                &src_positions,
                &src_loops,
                &src_face_counts,
                &face_normals,
                &selected_faces,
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
                &selected_faces,
                dir_mode,
                custom_axis,
                create_caps,
            )
        };

        if let Some(out_mesh) = frame.resources_mut().mesh_pool_mut().get_mut(out_handle) {
            apply_plan_full(&plan, &src_positions, out_mesh, distance);
        }

        frame
            .runtime_mut()
            .set_op_plan(node_id, OpPlan::Extrude(plan));
    }
}
