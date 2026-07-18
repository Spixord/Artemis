use crate::core::resources::mesh::Mesh;
use crate::core::resources::topology::{Id, Topology};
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

/// Returns a fixed displacement direction for global/custom-axis modes,
/// or `None` when a normal-based mode is in use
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
pub fn build_region_extrude_plan(
    key: ExtrudePlanKey,
    topo: &Topology,
    selected_faces: &[u32],
    dir_mode: u32,
    custom_axis: Vec3A,
    create_caps: bool,
) -> ExtrudePlan {
    let src_vert_count = topo.vertex_count();
    let selected_set: HashSet<u32> = selected_faces.iter().copied().collect();

    let fixed = axis_dir(dir_mode, custom_axis);

    // One normal for the whole region in face-normal mode.
    let region_dir = fixed.unwrap_or_else(|| {
        let mut n = Vec3A::ZERO;
        if let Some(face_normals) = topo.face_normals() {
            for &fi in selected_faces {
                if let Some(fn_) = face_normals.get(fi as usize) {
                    n += *fn_;
                }
            }
        }
        let len = n.length();
        if len > 1e-8 { n / len } else { Vec3A::Y }
    });

    let mut selected_directed: HashSet<(u32, u32)> = HashSet::new();
    let mut selected_vertices: HashSet<u32> = HashSet::new();
    let mut selected_face_loops: Vec<Vec<u32>> = Vec::with_capacity(selected_faces.len());
    let mut face_verts = Vec::new();

    for &fi in selected_faces {
        topo.face_vertices_into(fi as Id, &mut face_verts);
        let n = face_verts.len();
        if n < 3 {
            continue;
        }

        selected_face_loops.push(face_verts.clone());

        for i in 0..n {
            selected_directed.insert((face_verts[i], face_verts[(i + 1) % n]));
        }
        for &v in &face_verts {
            selected_vertices.insert(v);
        }
    }

    let mut boundary_edges: Vec<(u32, u32)> = Vec::new();
    for &(v0, v1) in &selected_directed {
        if !selected_directed.contains(&(v1, v0)) {
            boundary_edges.push((v0, v1));
        }
    }
    boundary_edges.sort_unstable();

    let mut selected_vertices: Vec<u32> = selected_vertices.into_iter().collect();
    selected_vertices.sort_unstable();

    let mut selected_vert_map: HashMap<u32, u32> = HashMap::with_capacity(selected_vertices.len());
    for (i, &v) in selected_vertices.iter().enumerate() {
        selected_vert_map.insert(v, src_vert_count as u32 + i as u32);
    }

    let new_vert_sources = selected_vertices;
    let displacement_dirs = vec![region_dir; new_vert_sources.len()];

    let mut output_loops: Vec<u32> = Vec::new();
    let mut output_face_counts: Vec<u32> = Vec::new();

    for fi in 0..topo.face_count() {
        if selected_set.contains(&(fi as u32)) {
            continue;
        }

        topo.face_vertices_into(fi as Id, &mut face_verts);
        if face_verts.is_empty() {
            continue;
        }

        output_loops.extend_from_slice(&face_verts);
        output_face_counts.push(face_verts.len() as u32);
    }

    if create_caps {
        for face_verts in &selected_face_loops {
            for &v in face_verts {
                output_loops.push(*selected_vert_map.get(&v).unwrap());
            }
            output_face_counts.push(face_verts.len() as u32);
        }
    }

    for &(v0, v1) in &boundary_edges {
        let iv0 = selected_vert_map[&v0];
        let iv1 = selected_vert_map[&v1];
        output_loops.extend_from_slice(&[v0, v1, iv1, iv0]);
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

/// Individual extrude: each selected face is extruded in isolation.
/// No boundary merging — each face gets its own private set of cap verts.
pub fn build_individual_extrude_plan(
    key: ExtrudePlanKey,
    topo: &Topology,
    selected_faces: &[u32],
    dir_mode: u32,
    custom_axis: Vec3A,
    create_caps: bool,
) -> ExtrudePlan {
    let src_vert_count = topo.vertex_count();
    let selected_set: HashSet<u32> = selected_faces.iter().copied().collect();

    let fixed = axis_dir(dir_mode, custom_axis);

    let mut face_verts = Vec::new();
    let mut output_loops: Vec<u32> = Vec::new();
    let mut output_face_counts: Vec<u32> = Vec::new();
    let mut new_vert_sources: Vec<u32> = Vec::new();
    let mut displacement_dirs: Vec<Vec3A> = Vec::new();

    for fi in 0..topo.face_count() {
        if selected_set.contains(&(fi as u32)) {
            continue;
        }

        topo.face_vertices_into(fi as Id, &mut face_verts);
        if face_verts.is_empty() {
            continue;
        }

        output_loops.extend_from_slice(&face_verts);
        output_face_counts.push(face_verts.len() as u32);
    }

    for &fi in selected_faces {
        topo.face_vertices_into(fi as Id, &mut face_verts);
        let n = face_verts.len();
        if n < 3 {
            continue;
        }

        let face_normals = topo.face_normals().unwrap_or(&[]);
        let face_normal = face_normals.get(fi as usize).copied().unwrap_or(Vec3A::Y);
        let cap_start = src_vert_count + new_vert_sources.len();

        for &src_v in &face_verts {
            new_vert_sources.push(src_v);
            displacement_dirs.push(fixed.unwrap_or(face_normal));
        }

        if create_caps {
            for i in 0..n {
                output_loops.push((cap_start + i) as u32);
            }
            output_face_counts.push(n as u32);
        }

        for i in 0..n {
            let v0 = face_verts[i];
            let v1 = face_verts[(i + 1) % n];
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

pub fn build_edge_extrude_plan(
    key: ExtrudePlanKey,
    topo: &Topology,
    selected_edges: &[u32],
    dir_mode: u32,
    custom_axis: Vec3A,
) -> ExtrudePlan {
    let src_vert_count = topo.vertex_count();
    let fixed = axis_dir(dir_mode, custom_axis);
    let edge_pairs = topo.edge_pairs();
    let vert_normals = topo.vertex_normals().unwrap_or(&[]);

    let mut cap_map: HashMap<u32, u32> = HashMap::with_capacity(selected_edges.len() * 2);
    let mut new_vert_sources: Vec<u32> = Vec::with_capacity(selected_edges.len() * 2);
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

    let mut output_loops: Vec<u32> = Vec::new();
    let mut output_face_counts: Vec<u32> = Vec::new();
    let mut face_verts = Vec::new();

    for fi in 0..topo.face_count() {
        topo.face_vertices_into(fi as Id, &mut face_verts);
        if face_verts.is_empty() {
            continue;
        }
        output_loops.extend_from_slice(&face_verts);
        output_face_counts.push(face_verts.len() as u32);
    }

    for &eid in selected_edges {
        let base = (eid as usize) * 2;
        let (Some(&v0), Some(&v1)) = (edge_pairs.get(base), edge_pairs.get(base + 1)) else {
            continue;
        };
        let nv0 = cap_map[&v0];
        let nv1 = cap_map[&v1];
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

pub fn build_vertex_extrude_plan(
    key: ExtrudePlanKey,
    topo: &Topology,
    selected_verts: &[u32],
    dir_mode: u32,
    custom_axis: Vec3A,
) -> ExtrudePlan {
    let src_vert_count = topo.vertex_count();
    let fixed = axis_dir(dir_mode, custom_axis);
    let vert_normals = topo.vertex_normals().unwrap_or(&[]);

    let mut new_vert_sources: Vec<u32> = Vec::with_capacity(selected_verts.len());
    let mut displacement_dirs: Vec<Vec3A> = Vec::with_capacity(selected_verts.len());
    let mut output_loops: Vec<u32> = Vec::new();
    let mut output_face_counts: Vec<u32> = Vec::new();

    for (i, &sv) in selected_verts.iter().enumerate() {
        let new_idx = (src_vert_count + i) as u32;
        new_vert_sources.push(sv);
        displacement_dirs.push(
            fixed.unwrap_or_else(|| vert_normals.get(sv as usize).copied().unwrap_or(Vec3A::Y)),
        );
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

pub fn apply_extrude_plan_full(
    plan: &ExtrudePlan,
    src_positions: &[Vec3A],
    mesh: &mut Mesh,
    distance: f32,
) {
    mesh.loops_mut().clone_from(&plan.output_loops);
    mesh.face_counts_mut().clone_from(&plan.output_face_counts);

    let total = plan.src_vert_count + plan.new_vert_sources.len();
    mesh.positions_mut().resize(total, Vec3A::ZERO);

    let copy_len = plan.src_vert_count.min(src_positions.len());
    mesh.positions_mut()[..copy_len].copy_from_slice(&src_positions[..copy_len]);

    apply_extrude_cap_positions(plan, src_positions, mesh.positions_mut(), distance);

    mesh.rebuild_derived();
}

pub fn apply_extrude_plan_positions_only(
    plan: &ExtrudePlan,
    src_positions: &[Vec3A],
    mesh: &mut Mesh,
    distance: f32,
) {
    let copy_len = plan.src_vert_count.min(src_positions.len());
    let out_positions = mesh.positions_update_mut();
    out_positions[..copy_len].copy_from_slice(&src_positions[..copy_len]);
    apply_extrude_cap_positions(plan, src_positions, out_positions, distance);
    mesh.mark_positions_dirty();
}

fn apply_extrude_cap_positions(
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
