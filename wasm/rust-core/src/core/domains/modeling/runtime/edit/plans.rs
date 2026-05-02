use glam::Vec3A;
use std::collections::{HashMap, HashSet};

pub const DIR_FACE_NORMAL: u32 = 0;
pub const DIR_VERTEX_NORMAL: u32 = 1;
pub const DIR_GLOBAL_X: u32 = 2;
pub const DIR_GLOBAL_Y: u32 = 3;
pub const DIR_GLOBAL_Z: u32 = 4;
pub const DIR_CUSTOM_AXIS: u32 = 5;

/// Everything that affects topology OR displacement directions, but not
/// `distance`. When this key matches the cached plan, only positions need
/// updating.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct ExtrudePlanKey {
    /// Bumped on any structural mutation.
    pub src_topology_version: u32,
    /// FNV-1a over the sorted selected face indices.
    pub selection_fingerprint: u64,
    pub dir_mode: u8,
    pub individual_faces: bool,
    pub create_caps: bool,
    pub custom_axis_bits: [u32; 3],
}

/// Result of the topology analysis for one Extrude node evaluation.
/// Stored in `ExecutionRuntimeState.op_plan_cache` keyed by `node_id`.
pub struct ExtrudePlan {
    pub key: ExtrudePlanKey,

    /// Number of vertices in the source mesh at plan-build time.
    /// Inner (cap) verts start at index `src_vert_count` in the output mesh.
    pub src_vert_count: usize,

    /// For each inner (extruded cap) vert:
    ///   `new_vert_sources[i]`   = index of the source boundary vert it was
    ///                             cloned from.
    ///   `displacement_dirs[i]`  = unit direction for this cap vert.
    /// New vert i lives at output_positions[src_vert_count + i].
    pub new_vert_sources: Vec<u32>,
    pub displacement_dirs: Vec<Vec3A>,

    /// Complete loops + face_counts describing the output mesh topology.
    /// Indices < src_vert_count refer to source (pass-through) verts.
    /// Indices >= src_vert_count refer to inner (cap) verts.
    pub output_loops: Vec<u32>,
    pub output_face_counts: Vec<u32>,
}

/// Build a flat `Vec<Vec<u32>>` mapping face_index → vertex_index_list.
fn build_face_vert_lists(loops: &[u32], face_counts: &[u32]) -> Vec<Vec<u32>> {
    let mut result = Vec::with_capacity(face_counts.len());
    let mut offset = 0usize;
    for &count in face_counts {
        let n = count as usize;
        result.push(loops[offset..offset + n].to_vec());
        offset += n;
    }
    result
}

/// True if any face in `selected_set` contains the directed edge v0 → v1.
#[inline]
fn selected_contains_directed_edge(
    selected_set: &HashSet<u32>,
    face_vert_lists: &[Vec<u32>],
    v0: u32,
    v1: u32,
) -> bool {
    for &fi in selected_set {
        let Some(verts) = face_vert_lists.get(fi as usize) else {
            continue;
        };
        let n = verts.len();
        for i in 0..n {
            if verts[i] == v0 && verts[(i + 1) % n] == v1 {
                return true;
            }
        }
    }
    false
}

/// Compute per-vertex displacement direction for a list of source vertex
/// indices, given the current direction mode.
fn compute_displacement_dirs(
    new_vert_sources: &[u32],
    selected_set: &HashSet<u32>,
    face_vert_lists: &[Vec<u32>],
    face_normals: &[Vec3A],
    dir_mode: u32,
    custom_axis: Vec3A,
) -> Vec<Vec3A> {
    new_vert_sources
        .iter()
        .map(|&src_vert| match dir_mode {
            DIR_GLOBAL_X => Vec3A::X,
            DIR_GLOBAL_Y => Vec3A::Y,
            DIR_GLOBAL_Z => Vec3A::Z,
            DIR_CUSTOM_AXIS => {
                let len = custom_axis.length();
                if len > 1e-7 {
                    custom_axis / len
                } else {
                    Vec3A::Y
                }
            }
            _ => {
                // Average face normals of selected faces that contain this vert.
                let mut acc = Vec3A::ZERO;
                let mut cnt = 0u32;
                for &fi in selected_set {
                    let Some(verts) = face_vert_lists.get(fi as usize) else {
                        continue;
                    };
                    if verts.contains(&src_vert) {
                        if let Some(&n) = face_normals.get(fi as usize) {
                            acc += n;
                            cnt += 1;
                        }
                    }
                }
                if cnt == 0 {
                    Vec3A::Y
                } else {
                    let avg = acc / cnt as f32;
                    let len = avg.length();
                    if len > 1e-7 { avg / len } else { Vec3A::Y }
                }
            }
        })
        .collect()
}

// ── Plan builders ─────────────────────────────────────────────────────────────

/// Region extrude: connected selected faces are treated as one region.
/// Boundary edges are found, boundary verts are duplicated as cap verts,
/// and side-wall quads are inserted.
pub fn build_region_plan(
    key: ExtrudePlanKey,
    positions: &[Vec3A],
    loops: &[u32],
    face_counts: &[u32],
    face_normals: &[Vec3A],
    selected_faces: &[u32],
    dir_mode: u32,
    custom_axis: Vec3A,
    create_caps: bool,
) -> ExtrudePlan {
    let src_vert_count = positions.len();
    let selected_set: HashSet<u32> = selected_faces.iter().copied().collect();
    let face_vert_lists = build_face_vert_lists(loops, face_counts);

    // Find boundary directed edges and register boundary verts.
    // A directed edge (v0 → v1) of a selected face is a boundary edge when
    // no other selected face has the reverse edge (v1 → v0).
    let mut boundary_edges: Vec<(u32, u32)> = Vec::new();
    // Maps boundary_vert → index of its inner (cap) twin in the output.
    let mut inner_vert_map: HashMap<u32, u32> = HashMap::new();

    let mut next_inner_idx = src_vert_count as u32;

    for &fi in &selected_set {
        let Some(verts) = face_vert_lists.get(fi as usize) else {
            continue;
        };
        let n = verts.len();
        for i in 0..n {
            let v0 = verts[i];
            let v1 = verts[(i + 1) % n];
            let is_boundary =
                !selected_contains_directed_edge(&selected_set, &face_vert_lists, v1, v0);
            if is_boundary {
                boundary_edges.push((v0, v1));
                for bv in [v0, v1] {
                    if !inner_vert_map.contains_key(&bv) {
                        inner_vert_map.insert(bv, next_inner_idx);
                        next_inner_idx += 1;
                    }
                }
            }
        }
    }

    // Build output loops + face_counts.
    let mut output_loops: Vec<u32> = Vec::new();
    let mut output_face_counts: Vec<u32> = Vec::new();

    // 1. Non-selected faces: copy verbatim.
    for (fi, face_verts) in face_vert_lists.iter().enumerate() {
        if selected_set.contains(&(fi as u32)) {
            continue;
        }
        output_loops.extend_from_slice(face_verts);
        output_face_counts.push(face_verts.len() as u32);
    }

    // 2. Cap faces (selected faces remapped to inner verts).
    if create_caps {
        for &fi in &selected_set {
            let Some(verts) = face_vert_lists.get(fi as usize) else {
                continue;
            };
            for &v in verts {
                output_loops.push(*inner_vert_map.get(&v).unwrap_or(&v));
            }
            output_face_counts.push(verts.len() as u32);
        }
    }

    // 3. Side-wall quads: one per boundary edge.
    //    Winding: outer_v0, outer_v1, inner_v1, inner_v0
    //    (matches CCW convention when faces extrude outward)
    for &(v0, v1) in &boundary_edges {
        let iv0 = *inner_vert_map.get(&v0).unwrap_or(&v0);
        let iv1 = *inner_vert_map.get(&v1).unwrap_or(&v1);
        output_loops.extend_from_slice(&[v0, v1, iv1, iv0]);
        output_face_counts.push(4);
    }

    // Stable ordering: sort by output index so new_vert_sources[i] matches
    // output_mesh.positions[src_vert_count + i].
    let mut inner_list: Vec<(u32, u32)> = inner_vert_map.into_iter().collect();
    inner_list.sort_by_key(|(_, new_idx)| *new_idx);
    let new_vert_sources: Vec<u32> = inner_list.iter().map(|(src, _)| *src).collect();

    let displacement_dirs = compute_displacement_dirs(
        &new_vert_sources,
        &selected_set,
        &face_vert_lists,
        face_normals,
        dir_mode,
        custom_axis,
    );

    ExtrudePlan {
        key,
        src_vert_count,
        new_vert_sources,
        displacement_dirs,
        output_loops,
        output_face_counts,
    }
}

/// Individual extrude: each selected face is extruded in isolation.
/// No boundary merging — each face gets its own private set of cap verts.
pub fn build_individual_plan(
    key: ExtrudePlanKey,
    positions: &[Vec3A],
    loops: &[u32],
    face_counts: &[u32],
    face_normals: &[Vec3A],
    selected_faces: &[u32],
    dir_mode: u32,
    custom_axis: Vec3A,
    create_caps: bool,
) -> ExtrudePlan {
    let src_vert_count = positions.len();
    let selected_set: HashSet<u32> = selected_faces.iter().copied().collect();
    let face_vert_lists = build_face_vert_lists(loops, face_counts);

    let mut output_loops: Vec<u32> = Vec::new();
    let mut output_face_counts: Vec<u32> = Vec::new();
    let mut new_vert_sources: Vec<u32> = Vec::new();
    let mut displacement_dirs: Vec<Vec3A> = Vec::new();

    // Non-selected faces pass through unchanged.
    for (fi, face_verts) in face_vert_lists.iter().enumerate() {
        if selected_set.contains(&(fi as u32)) {
            continue;
        }
        output_loops.extend_from_slice(face_verts);
        output_face_counts.push(face_verts.len() as u32);
    }

    for &fi in selected_faces {
        let Some(verts) = face_vert_lists.get(fi as usize) else {
            continue;
        };
        let n = verts.len();
        let face_normal = face_normals.get(fi as usize).copied().unwrap_or(Vec3A::Y);

        // Each face gets its own private cap vert set.
        let cap_start = src_vert_count + new_vert_sources.len();

        for &src_v in verts {
            new_vert_sources.push(src_v);
            let dir = match dir_mode {
                DIR_GLOBAL_X => Vec3A::X,
                DIR_GLOBAL_Y => Vec3A::Y,
                DIR_GLOBAL_Z => Vec3A::Z,
                DIR_CUSTOM_AXIS => {
                    let len = custom_axis.length();
                    if len > 1e-7 {
                        custom_axis / len
                    } else {
                        Vec3A::Y
                    }
                }
                _ => face_normal,
            };
            displacement_dirs.push(dir);
        }

        // Cap face (remapped to inner verts).
        if create_caps {
            for i in 0..n {
                output_loops.push((cap_start + i) as u32);
            }
            output_face_counts.push(n as u32);
        }

        // Side-wall quads around each edge of the original face.
        for i in 0..n {
            let v0 = verts[i];
            let v1 = verts[(i + 1) % n];
            let iv0 = (cap_start + i) as u32;
            let iv1 = (cap_start + (i + 1) % n) as u32;
            output_loops.extend_from_slice(&[v0, v1, iv1, iv0]);
            output_face_counts.push(4);
        }
    }

    ExtrudePlan {
        key,
        src_vert_count,
        new_vert_sources,
        displacement_dirs,
        output_loops,
        output_face_counts,
    }
}

/// Full apply: sets topology AND recomputes all cap positions.
/// Called on first evaluation or after a topology-invalidating change.
pub fn apply_plan_full(
    plan: &ExtrudePlan,
    src_positions: &[Vec3A],
    mesh: &mut crate::core::mesh::Mesh,
    distance: f32,
) {
    mesh.loops_mut().clone_from(&plan.output_loops);
    mesh.face_counts_mut().clone_from(&plan.output_face_counts);

    let total = plan.src_vert_count + plan.new_vert_sources.len();
    mesh.positions_mut().resize(total, Vec3A::ZERO);

    let copy_len = plan.src_vert_count.min(src_positions.len());
    mesh.positions_mut()[..copy_len].copy_from_slice(&src_positions[..copy_len]);

    apply_cap_positions(plan, src_positions, mesh.positions_mut(), distance);

    mesh.rebuild_derived();
}

/// Fast path: only recompute cap vert positions.
/// Topology (loops, face_counts) is unchanged — only positions are written.
/// Still re-copies source positions because an upstream node may have moved them.
pub fn apply_plan_positions_only(
    plan: &ExtrudePlan,
    src_positions: &[Vec3A],
    mesh: &mut crate::core::mesh::Mesh,
    distance: f32,
) {
    let copy_len = plan.src_vert_count.min(src_positions.len());

    // Use positions_update_mut for BOTH writes — this never calls mark_dirty(),
    // so triangle_face_id / face_ids / indices survive intact for the overlay.
    let out_positions = mesh.positions_update_mut();
    out_positions[..copy_len].copy_from_slice(&src_positions[..copy_len]);
    apply_cap_positions(plan, src_positions, out_positions, distance);

    // Signal GPU re-upload without destroying topology-derived arrays.
    mesh.mark_positions_dirty();
}

#[inline]
fn apply_cap_positions(
    plan: &ExtrudePlan,
    src_positions: &[Vec3A],
    out_positions: &mut Vec<Vec3A>,
    distance: f32,
) {
    for (i, (&src_idx, &dir)) in plan
        .new_vert_sources
        .iter()
        .zip(plan.displacement_dirs.iter())
        .enumerate()
    {
        let base = src_positions
            .get(src_idx as usize)
            .copied()
            .unwrap_or(Vec3A::ZERO);
        if let Some(p) = out_positions.get_mut(plan.src_vert_count + i) {
            *p = base + dir * distance;
        }
    }
}
