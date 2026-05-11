use glam::Vec3A;
use std::collections::{HashMap, HashSet};

pub const DIR_GLOBAL_X: u32 = 2;
pub const DIR_GLOBAL_Y: u32 = 3;
pub const DIR_GLOBAL_Z: u32 = 4;
pub const DIR_CUSTOM_AXIS: u32 = 5;

/// Everything that affects topology OR displacement directions, but not
/// `distance`. When this key matches the cached plan, only positions need
/// updating.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct ExtrudePlanKey {
    pub src_topology_version: u32,
    pub selection_fingerprint: u64,
    pub element_type: u8,
    pub dir_mode: u8,
    pub individual_faces: bool, // face mode only
    pub create_caps: bool,      // face mode only
    pub custom_axis_bits: [u32; 3],
}

pub struct ExtrudePlan {
    pub key: ExtrudePlanKey,
    pub src_vert_count: usize,

    /// For each new vert i:
    ///   `new_vert_sources[i]`  = source vert it was cloned from.
    ///   `displacement_dirs[i]` = unit direction for this vert.
    /// New vert i lives at output_positions[src_vert_count + i].
    pub new_vert_sources: Vec<u32>,
    pub displacement_dirs: Vec<Vec3A>,

    /// Complete loops + face_counts describing the output mesh topology.
    pub output_loops: Vec<u32>,
    pub output_face_counts: Vec<u32>,
}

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

fn build_vertex_normals(
    face_vert_lists: &[Vec<u32>],
    face_normals: &[Vec3A],
    vert_count: usize,
    face_filter: Option<&HashSet<u32>>,
) -> Vec<Vec3A> {
    let mut out = vec![Vec3A::ZERO; vert_count];
    for (fi, verts) in face_vert_lists.iter().enumerate() {
        if let Some(filter) = face_filter {
            if !filter.contains(&(fi as u32)) {
                continue;
            }
        }
        let fn_ = face_normals.get(fi).copied().unwrap_or(Vec3A::Y);
        for &v in verts {
            if let Some(slot) = out.get_mut(v as usize) {
                *slot += fn_;
            }
        }
    }
    for n in &mut out {
        let len = n.length();
        if len > 1e-7 {
            *n /= len;
        } else {
            *n = Vec3A::Y;
        }
    }
    out
}

/// Returns a fixed displacement direction for global/custom-axis modes,
/// or `None` when a normal-based mode is in use
#[inline]
fn axis_dir(dir_mode: u32, custom_axis: Vec3A) -> Option<Vec3A> {
    match dir_mode {
        DIR_GLOBAL_X => Some(Vec3A::X),
        DIR_GLOBAL_Y => Some(Vec3A::Y),
        DIR_GLOBAL_Z => Some(Vec3A::Z),
        DIR_CUSTOM_AXIS => {
            let len = custom_axis.length();
            Some(if len > 1e-7 {
                custom_axis / len
            } else {
                Vec3A::Y
            })
        }
        _ => None,
    }
}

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

    let selected_directed: HashSet<(u32, u32)> = selected_set
        .iter()
        .filter_map(|&fi| face_vert_lists.get(fi as usize))
        .flat_map(|verts| {
            let n = verts.len();
            (0..n).map(move |i| (verts[i], verts[(i + 1) % n]))
        })
        .collect();

    let mut boundary_edges: Vec<(u32, u32)> = Vec::new();
    let mut inner_vert_map: HashMap<u32, u32> = HashMap::new();
    let mut next_inner = src_vert_count as u32;

    for &(v0, v1) in &selected_directed {
        if !selected_directed.contains(&(v1, v0)) {
            boundary_edges.push((v0, v1));
            for &bv in &[v0, v1] {
                inner_vert_map.entry(bv).or_insert_with(|| {
                    let idx = next_inner;
                    next_inner += 1;
                    idx
                });
            }
        }
    }

    let mut output_loops: Vec<u32> = Vec::new();
    let mut output_face_counts: Vec<u32> = Vec::new();

    for (fi, verts) in face_vert_lists.iter().enumerate() {
        if !selected_set.contains(&(fi as u32)) {
            output_loops.extend_from_slice(verts);
            output_face_counts.push(verts.len() as u32);
        }
    }

    if create_caps {
        for &fi in &selected_set {
            if let Some(verts) = face_vert_lists.get(fi as usize) {
                for &v in verts {
                    output_loops.push(*inner_vert_map.get(&v).unwrap_or(&v));
                }
                output_face_counts.push(verts.len() as u32);
            }
        }
    }

    for &(v0, v1) in &boundary_edges {
        let iv0 = inner_vert_map[&v0];
        let iv1 = inner_vert_map[&v1];
        output_loops.extend_from_slice(&[v0, v1, iv1, iv0]);
        output_face_counts.push(4);
    }

    let mut inner_list: Vec<(u32, u32)> = inner_vert_map.into_iter().collect();
    inner_list.sort_by_key(|(_, new_idx)| *new_idx);
    let new_vert_sources: Vec<u32> = inner_list.iter().map(|(src, _)| *src).collect();

    let vert_normals = build_vertex_normals(
        &face_vert_lists,
        face_normals,
        src_vert_count,
        Some(&selected_set),
    );
    let fixed = axis_dir(dir_mode, custom_axis);
    let displacement_dirs = new_vert_sources
        .iter()
        .map(|&v| {
            fixed.unwrap_or_else(|| vert_normals.get(v as usize).copied().unwrap_or(Vec3A::Y))
        })
        .collect();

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

    for (fi, verts) in face_vert_lists.iter().enumerate() {
        if !selected_set.contains(&(fi as u32)) {
            output_loops.extend_from_slice(verts);
            output_face_counts.push(verts.len() as u32);
        }
    }

    // Pre-resolve axis direction; None means use per-face normal.
    let fixed = axis_dir(dir_mode, custom_axis);

    for &fi in selected_faces {
        let Some(verts) = face_vert_lists.get(fi as usize) else {
            continue;
        };
        let n = verts.len();
        let face_normal = face_normals.get(fi as usize).copied().unwrap_or(Vec3A::Y);
        let cap_start = src_vert_count + new_vert_sources.len();

        for &src_v in verts {
            new_vert_sources.push(src_v);
            // For both DIR_FACE_NORMAL and DIR_VERTEX_NORMAL in individual
            // mode, the face's own normal is used (vertex normals would produce
            // the same visual since each face is independent).
            displacement_dirs.push(fixed.unwrap_or(face_normal));
        }

        if create_caps {
            for i in 0..n {
                output_loops.push((cap_start + i) as u32);
            }
            output_face_counts.push(n as u32);
        }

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

pub fn build_edge_plan(
    key: ExtrudePlanKey,
    positions: &[Vec3A],
    loops: &[u32],
    face_counts: &[u32],
    face_normals: &[Vec3A],
    edge_pairs: &[u32],
    selected_edges: &[u32],
    dir_mode: u32,
    custom_axis: Vec3A,
) -> ExtrudePlan {
    let src_vert_count = positions.len();
    let face_vert_lists = build_face_vert_lists(loops, face_counts);

    // Average all adjacent face normals per vertex.
    let vert_normals = build_vertex_normals(&face_vert_lists, face_normals, src_vert_count, None);
    let fixed = axis_dir(dir_mode, custom_axis);

    // Deduplicate shared endpoints across selected edges so the extruded
    // surface is continuous (one new vert per unique boundary endpoint).
    let mut cap_map: HashMap<u32, u32> = HashMap::new();
    let mut new_vert_sources: Vec<u32> = Vec::new();
    let mut next_idx = src_vert_count as u32;

    for &eid in selected_edges {
        let base = (eid as usize) * 2;
        let (Some(&v0), Some(&v1)) = (edge_pairs.get(base), edge_pairs.get(base + 1)) else {
            continue;
        };
        for &v in &[v0, v1] {
            cap_map.entry(v).or_insert_with(|| {
                new_vert_sources.push(v);
                let idx = next_idx;
                next_idx += 1;
                idx
            });
        }
    }

    let displacement_dirs: Vec<Vec3A> = new_vert_sources
        .iter()
        .map(|&v| {
            fixed.unwrap_or_else(|| vert_normals.get(v as usize).copied().unwrap_or(Vec3A::Y))
        })
        .collect();

    // All existing faces pass through unchanged; one quad is appended per edge.
    let mut output_loops: Vec<u32> = loops.to_vec();
    let mut output_face_counts: Vec<u32> = face_counts.to_vec();

    for &eid in selected_edges {
        let base = (eid as usize) * 2;
        let (Some(&v0), Some(&v1)) = (edge_pairs.get(base), edge_pairs.get(base + 1)) else {
            continue;
        };
        let nv0 = cap_map[&v0];
        let nv1 = cap_map[&v1];
        // CCW: original edge first, then new edge reversed.
        output_loops.extend_from_slice(&[v0, v1, nv1, nv0]);
        output_face_counts.push(4);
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

pub fn build_vertex_plan(
    key: ExtrudePlanKey,
    positions: &[Vec3A],
    loops: &[u32],
    face_counts: &[u32],
    face_normals: &[Vec3A],
    selected_verts: &[u32],
    dir_mode: u32,
    custom_axis: Vec3A,
) -> ExtrudePlan {
    let src_vert_count = positions.len();
    let face_vert_lists = build_face_vert_lists(loops, face_counts);
    let vert_normals = build_vertex_normals(&face_vert_lists, face_normals, src_vert_count, None);
    let fixed = axis_dir(dir_mode, custom_axis);

    let mut new_vert_sources: Vec<u32> = Vec::with_capacity(selected_verts.len());
    let mut displacement_dirs: Vec<Vec3A> = Vec::with_capacity(selected_verts.len());
    let mut output_loops: Vec<u32> = loops.to_vec();
    let mut output_face_counts: Vec<u32> = face_counts.to_vec();

    for (i, &sv) in selected_verts.iter().enumerate() {
        let new_idx = (src_vert_count + i) as u32;
        new_vert_sources.push(sv);
        displacement_dirs.push(
            fixed.unwrap_or_else(|| vert_normals.get(sv as usize).copied().unwrap_or(Vec3A::Y)),
        );
        // 2-gon connecting original vertex to its extruded copy.
        output_loops.extend_from_slice(&[sv, new_idx]);
        output_face_counts.push(2);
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

pub fn apply_plan_positions_only(
    plan: &ExtrudePlan,
    src_positions: &[Vec3A],
    mesh: &mut crate::core::mesh::Mesh,
    distance: f32,
) {
    let copy_len = plan.src_vert_count.min(src_positions.len());
    let out_positions = mesh.positions_update_mut();
    out_positions[..copy_len].copy_from_slice(&src_positions[..copy_len]);
    apply_cap_positions(plan, src_positions, out_positions, distance);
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
