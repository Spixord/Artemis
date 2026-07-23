use crate::core::resources::mesh::Mesh;
use crate::core::resources::topology::{Id, Topology};
use glam::Vec3A;
use std::collections::{HashMap, HashSet, VecDeque};

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct InsetPlanKey {
    pub src_topology_version: u32,
    pub selection_fingerprint: u64,
}

#[derive(Debug, Clone)]
pub struct InsetComponentPlan {
    pub source_faces: Vec<u32>,
    pub source_vertices: Vec<u32>,
    pub face_loops: Vec<Vec<u32>>,
    pub boundary_edges: Vec<(u32, u32)>,
}

#[derive(Debug, Clone)]
pub struct InsetPlan {
    pub key: InsetPlanKey,
    pub src_vert_count: usize,

    /// New verts are appended after the source verts.
    /// `new_vert_sources[i]` is the source vertex for the i-th new vertex.
    /// `new_vert_components[i]` is the component index that vertex belongs to.
    pub new_vert_sources: Vec<u32>,
    pub new_vert_components: Vec<u32>,

    pub components: Vec<InsetComponentPlan>,

    /// Final topology.
    pub output_loops: Vec<u32>,
    pub output_face_counts: Vec<u32>,
}

fn edge_key(a: u32, b: u32) -> (u32, u32) {
    if a < b { (a, b) } else { (b, a) }
}

fn normalize_or_zero(v: Vec3A) -> Vec3A {
    let len2 = v.length_squared();
    if len2 > 1e-20 {
        v / len2.sqrt()
    } else {
        Vec3A::ZERO
    }
}

fn orthonormal_basis(normal: Vec3A) -> (Vec3A, Vec3A) {
    let n = normalize_or_zero(normal);
    let fallback = if n.y.abs() < 0.999 { Vec3A::Y } else { Vec3A::X };
    let t = normalize_or_zero(n.cross(fallback));
    let b = normalize_or_zero(n.cross(t));
    if t == Vec3A::ZERO || b == Vec3A::ZERO {
        (Vec3A::X, Vec3A::Z)
    } else {
        (t, b)
    }
}

fn face_normal_from_loop(loop_verts: &[u32], src_positions: &[Vec3A]) -> Vec3A {
    if loop_verts.len() < 3 {
        return Vec3A::ZERO;
    }

    let p0 = src_positions
        .get(loop_verts[0] as usize)
        .copied()
        .unwrap_or(Vec3A::ZERO);

    let mut n = Vec3A::ZERO;
    for i in 1..(loop_verts.len() - 1) {
        let p1 = src_positions
            .get(loop_verts[i] as usize)
            .copied()
            .unwrap_or(Vec3A::ZERO);
        let p2 = src_positions
            .get(loop_verts[i + 1] as usize)
            .copied()
            .unwrap_or(Vec3A::ZERO);
        n += (p1 - p0).cross(p2 - p0);
    }

    normalize_or_zero(n)
}

fn average_face_normal(face_loops: &[Vec<u32>], src_positions: &[Vec3A]) -> Vec3A {
    let mut n = Vec3A::ZERO;
    for loop_verts in face_loops {
        n += face_normal_from_loop(loop_verts, src_positions);
    }
    normalize_or_zero(n)
}

fn average_position(vertices: &[u32], src_positions: &[Vec3A]) -> Vec3A {
    if vertices.is_empty() {
        return Vec3A::ZERO;
    }

    let mut sum = Vec3A::ZERO;
    let mut count = 0.0f32;

    for &v in vertices {
        if let Some(p) = src_positions.get(v as usize) {
            sum += *p;
            count += 1.0;
        }
    }

    if count > 0.0 {
        sum / count
    } else {
        Vec3A::ZERO
    }
}

pub fn fingerprint_selection(indices: &[u32]) -> u64 {
    // Order-independent and stable enough for cached plan reuse.
    let mut sorted = indices.to_vec();
    sorted.sort_unstable();
    sorted.dedup();

    let mut h: u64 = 0xcbf29ce484222325;
    for v in sorted {
        let mut x = v as u64;
        x ^= x >> 33;
        x = x.wrapping_mul(0xff51afd7ed558ccd);
        x ^= x >> 33;
        x = x.wrapping_mul(0xc4ceb9fe1a85ec53);
        x ^= x >> 33;

        h ^= x;
        h = h.wrapping_mul(0x100000001b3);
    }
    h
}

pub fn build_inset_plan(
    key: InsetPlanKey,
    topo: &Topology,
    selected_faces: &[u32],
) -> InsetPlan {
    let src_vert_count = topo.vertex_count();

    let mut selected_faces: Vec<u32> = selected_faces.iter().copied().collect();
    selected_faces.sort_unstable();
    selected_faces.dedup();

    let selected_set: HashSet<u32> = selected_faces.iter().copied().collect();

    let mut face_loops_by_face: HashMap<u32, Vec<u32>> = HashMap::with_capacity(selected_faces.len());
    let mut edge_to_faces: HashMap<(u32, u32), Vec<u32>> = HashMap::with_capacity(selected_faces.len() * 4);

    let mut face_verts = Vec::new();

    for &fi in &selected_faces {
        topo.face_vertices_into(fi as Id, &mut face_verts);
        if face_verts.len() < 3 {
            continue;
        }

        face_loops_by_face.insert(fi, face_verts.clone());

        for i in 0..face_verts.len() {
            let a = face_verts[i];
            let b = face_verts[(i + 1) % face_verts.len()];
            edge_to_faces
                .entry(edge_key(a, b))
                .or_default()
                .push(fi);
        }
    }

    let mut valid_selected_faces: Vec<u32> = face_loops_by_face.keys().copied().collect();
    valid_selected_faces.sort_unstable();

    let mut unvisited: HashSet<u32> = valid_selected_faces.iter().copied().collect();
    let mut components_face_indices: Vec<Vec<u32>> = Vec::new();

    for &seed in &valid_selected_faces {
        if !unvisited.remove(&seed) {
            continue;
        }

        let mut queue = VecDeque::new();
        queue.push_back(seed);

        let mut comp_faces = Vec::new();

        while let Some(fi) = queue.pop_front() {
            comp_faces.push(fi);

            if let Some(loop_verts) = face_loops_by_face.get(&fi) {
                for i in 0..loop_verts.len() {
                    let a = loop_verts[i];
                    let b = loop_verts[(i + 1) % loop_verts.len()];
                    let e = edge_key(a, b);

                    if let Some(neighs) = edge_to_faces.get(&e) {
                        for &nfi in neighs {
                            if unvisited.remove(&nfi) {
                                queue.push_back(nfi);
                            }
                        }
                    }
                }
            }
        }

        comp_faces.sort_unstable();
        components_face_indices.push(comp_faces);
    }

    let mut components: Vec<InsetComponentPlan> = Vec::with_capacity(components_face_indices.len());

    let mut new_vert_sources: Vec<u32> = Vec::new();
    let mut new_vert_components: Vec<u32> = Vec::new();
    let mut output_loops: Vec<u32> = Vec::new();
    let mut output_face_counts: Vec<u32> = Vec::new();

    // Keep all unselected faces as-is.
    for fi in 0..topo.face_count() {
        let fi_u32 = fi as u32;
        if selected_set.contains(&fi_u32) {
            continue;
        }

        topo.face_vertices_into(fi as Id, &mut face_verts);
        if face_verts.is_empty() {
            continue;
        }

        output_loops.extend_from_slice(&face_verts);
        output_face_counts.push(face_verts.len() as u32);
    }

    // Build each inset component.
    for (component_idx, comp_faces) in components_face_indices.into_iter().enumerate() {
        let mut selected_vertices_set: HashSet<u32> = HashSet::new();
        let mut selected_directed: HashSet<(u32, u32)> = HashSet::new();
        let mut comp_face_loops: Vec<Vec<u32>> = Vec::with_capacity(comp_faces.len());

        for &fi in &comp_faces {
            if let Some(loop_verts) = face_loops_by_face.get(&fi) {
                comp_face_loops.push(loop_verts.clone());

                for i in 0..loop_verts.len() {
                    let a = loop_verts[i];
                    let b = loop_verts[(i + 1) % loop_verts.len()];
                    selected_directed.insert((a, b));
                    selected_vertices_set.insert(a);
                    selected_vertices_set.insert(b);
                }
            }
        }

        let mut source_vertices: Vec<u32> = selected_vertices_set.into_iter().collect();
        source_vertices.sort_unstable();

        let mut boundary_edges: Vec<(u32, u32)> = Vec::new();
        for &(a, b) in &selected_directed {
            if !selected_directed.contains(&(b, a)) {
                boundary_edges.push((a, b));
            }
        }
        boundary_edges.sort_unstable();

        let component = InsetComponentPlan {
            source_faces: comp_faces.clone(),
            source_vertices: source_vertices.clone(),
            face_loops: comp_face_loops.clone(),
            boundary_edges: boundary_edges.clone(),
        };

        let mut local_map: HashMap<u32, u32> = HashMap::with_capacity(source_vertices.len());
        for &src_v in &source_vertices {
            let new_idx = (src_vert_count + new_vert_sources.len()) as u32;
            local_map.insert(src_v, new_idx);
            new_vert_sources.push(src_v);
            new_vert_components.push(component_idx as u32);
        }

        // Inner faces: exact duplicated topology of the selected region.
        for loop_verts in &comp_face_loops {
            for &v in loop_verts {
                output_loops.push(*local_map.get(&v).expect("missing inset vertex map"));
            }
            output_face_counts.push(loop_verts.len() as u32);
        }

        // Side walls around the component boundary.
        for &(a, b) in &boundary_edges {
            let na = *local_map.get(&a).expect("missing inset vertex map");
            let nb = *local_map.get(&b).expect("missing inset vertex map");
            output_loops.extend_from_slice(&[a, b, nb, na]);
            output_face_counts.push(4);
        }

        components.push(component);
    }

    InsetPlan {
        key,
        src_vert_count,
        new_vert_sources,
        new_vert_components,
        components,
        output_loops,
        output_face_counts,
    }
}

pub fn apply_inset_plan_full(
    plan: &InsetPlan,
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

    apply_inset_plan_positions_only(plan, src_positions, mesh, distance);
    mesh.rebuild_derived();
}

pub fn apply_inset_plan_positions_only(
    plan: &InsetPlan,
    src_positions: &[Vec3A],
    mesh: &mut Mesh,
    distance: f32,
) {
    let copy_len = plan.src_vert_count.min(src_positions.len());
    let out_positions = mesh.positions_update_mut();
    out_positions[..copy_len].copy_from_slice(&src_positions[..copy_len]);

    let mut component_centers: Vec<Vec3A> = Vec::with_capacity(plan.components.len());
    let mut component_tangents: Vec<Vec3A> = Vec::with_capacity(plan.components.len());
    let mut component_bitangents: Vec<Vec3A> = Vec::with_capacity(plan.components.len());

    for comp in &plan.components {
        let center = average_position(&comp.source_vertices, src_positions);
        let normal = average_face_normal(&comp.face_loops, src_positions);
        let (t, b) = orthonormal_basis(normal);

        component_centers.push(center);
        component_tangents.push(t);
        component_bitangents.push(b);
    }

    for (i, (&src_idx, &comp_idx)) in plan
        .new_vert_sources
        .iter()
        .zip(plan.new_vert_components.iter())
        .enumerate()
    {
        let comp_idx = comp_idx as usize;
        let center = component_centers[comp_idx];
        let t = component_tangents[comp_idx];
        let b = component_bitangents[comp_idx];

        let base = src_positions
            .get(src_idx as usize)
            .copied()
            .unwrap_or(Vec3A::ZERO);

        let off = base - center;
        let x = off.dot(t);
        let y = off.dot(b);
        let radius = (x * x + y * y).sqrt();

        let dir = if radius > 1e-7 {
            normalize_or_zero(t * x + b * y)
        } else {
            Vec3A::ZERO
        };

        let remaining = (radius - distance).max(0.0);
        if let Some(p) = out_positions.get_mut(plan.src_vert_count + i) {
            *p = center + dir * remaining;
        }
    }

    mesh.mark_positions_dirty();
}
