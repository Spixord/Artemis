use crate::core::resources::mesh::Mesh;
use crate::core::resources::topology::{Id, Topology};
use glam::Vec3A;
use std::collections::{HashMap, HashSet};

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct BevelPlanKey {
    pub src_topology_version: u32,
    pub selection_fingerprint: u64,
    pub element_type: u8,
    pub clamp_overlap: bool,
    pub segments: u32,
}

#[derive(Debug, Clone, Copy)]
pub struct BoundaryDisplacement {
    pub source: u32,
    pub displacement_dir: Vec3A, // Normal vector pointing INWARD (-face_normal)
    pub max_offset: f32,
}

#[derive(Debug, Clone, Copy)]
pub struct BevelVertex {
    pub source: u32,
    pub ring: u32, // 1..=segments
    pub face_normal: Vec3A,
    pub miter_dir: Vec3A,
    pub miter_scale: f32,
    pub max_offset: f32,
}

#[derive(Debug, Clone)]
pub struct BevelPlan {
    pub key: BevelPlanKey,
    pub src_vert_count: usize,
    pub segments: u32,
    pub boundary_displacements: Vec<BoundaryDisplacement>,
    pub generated: Vec<BevelVertex>,
    pub output_loops: Vec<u32>,
    pub output_face_counts: Vec<u32>,
}

#[derive(Debug, Clone, Copy)]
struct CornerBuild {
    source: u32,
    face_normal: Vec3A,
    miter_dir: Vec3A,
    miter_scale: f32,
    max_offset: f32,
}

fn unit_or(v: Vec3A, fallback: Vec3A) -> Vec3A {
    let len = v.length();
    if len > 1e-7 { v / len } else { fallback }
}

fn bevel_profile_t(t: f32, profile: f32) -> f32 {
    let t = t.clamp(0.0, 1.0);
    let p = profile.clamp(0.0, 1.0);

    if (p - 0.5).abs() < 1e-4 {
        return t;
    }

    if p < 0.5 {
        let k = 1.0 + (0.5 - p) * 8.0;
        t.powf(k)
    } else {
        let k = 1.0 + (p - 0.5) * 8.0;
        1.0 - (1.0 - t).powf(k)
    }
}

fn bevel_profile_arc(t: f32, profile: f32) -> (f32, f32) {
    let warped = bevel_profile_t(t, profile);
    let theta = warped * std::f32::consts::FRAC_PI_2;
    (theta.sin(), 1.0 - theta.cos())
}

fn build_corner_data(
    positions: &[Vec3A],
    verts: &[u32],
    face_normal: Vec3A,
    face_center: Vec3A,
) -> Option<Vec<CornerBuild>> {
    let n = verts.len();
    if n < 3 {
        return None;
    }

    let mut out = Vec::with_capacity(n);

    for i in 0..n {
        let v = verts[i];
        let prev = verts[(i + n - 1) % n];
        let next = verts[(i + 1) % n];

        let p = positions.get(v as usize).copied()?;
        let prev_p = positions.get(prev as usize).copied().unwrap_or(p);
        let next_p = positions.get(next as usize).copied().unwrap_or(p);

        let to_prev = prev_p - p;
        let to_next = next_p - p;

        let prev_len = to_prev.length();
        let next_len = to_next.length();
        if prev_len < 1e-7 || next_len < 1e-7 {
            return None;
        }

        let e_prev = to_prev / prev_len;
        let e_next = to_next / next_len;

        let normal = if face_normal.length_squared() > 1e-12 {
            face_normal.normalize()
        } else {
            Vec3A::Y
        };

        let mut miter_dir = unit_or(e_prev + e_next, normal.cross(e_prev));
        if miter_dir.length_squared() < 1e-12 {
            miter_dir = normal.cross(Vec3A::X);
        }
        if miter_dir.length_squared() < 1e-12 {
            miter_dir = normal.cross(Vec3A::Z);
        }
        if miter_dir.length_squared() < 1e-12 {
            miter_dir = face_center - p;
        }
        if miter_dir.length_squared() < 1e-12 {
            miter_dir = Vec3A::X;
        }

        if miter_dir.dot(face_center - p) < 0.0 {
            miter_dir = -miter_dir;
        }

        let denom = e_prev.dot(miter_dir).abs().max(1e-4);
        let miter_scale = 1.0 / denom;
        let max_offset = 0.5 * prev_len.min(next_len);

        out.push(CornerBuild {
            source: v,
            face_normal: normal,
            miter_dir: miter_dir.normalize_or_zero(),
            miter_scale,
            max_offset: max_offset.max(0.0),
        });
    }

    Some(out)
}

pub fn build_face_bevel_plan(
    key: BevelPlanKey,
    topo: &Topology,
    positions: &[Vec3A],
    selected_faces: &[u32],
    segments: u32,
) -> BevelPlan {
    let segments = segments.max(1);
    let src_vert_count = topo.vertex_count();
    let selected_set: HashSet<u32> = selected_faces.iter().copied().collect();
    let face_normals_cache = topo.face_normals();

    let mut output_loops: Vec<u32> = Vec::new();
    let mut output_face_counts: Vec<u32> = Vec::new();
    let mut generated: Vec<BevelVertex> = Vec::new();

    // Accumulate boundary vertex displacements so shared verts move cleanly
    let mut boundary_map: HashMap<u32, (Vec3A, f32, u32)> = HashMap::new();

    for fi in 0..topo.face_count() {
        if selected_set.contains(&(fi as u32)) {
            continue;
        }
        let verts = topo.face_vertices(fi as Id);
        if !verts.is_empty() {
            output_loops.extend_from_slice(&verts);
            output_face_counts.push(verts.len() as u32);
        }
    }

    for &face_id in selected_faces {
        let verts = topo.face_vertices(face_id as Id);
        let n = verts.len();
        if n < 3 {
            continue;
        }

        let face_normal = face_normals_cache
            .and_then(|ns| ns.get(face_id as usize).copied())
            .unwrap_or(Vec3A::Y);

        let mut face_center = Vec3A::ZERO;
        let mut count = 0usize;
        for &v in &verts {
            if let Some(p) = positions.get(v as usize).copied() {
                face_center += p;
                count += 1;
            }
        }
        if count == 0 {
            continue;
        }
        face_center /= count as f32;

        let Some(corners) = build_corner_data(positions, &verts, face_normal, face_center) else {
            continue;
        };

        for corner in &corners {
            let entry =
                boundary_map
                    .entry(corner.source)
                    .or_insert((Vec3A::ZERO, corner.max_offset, 0));
            entry.0 += corner.face_normal;
            entry.1 = entry.1.min(corner.max_offset);
            entry.2 += 1;
        }

        let mut prev_ring: Vec<u32> = verts.clone();

        for ring in 1..=segments {
            let mut curr_ring: Vec<u32> = Vec::with_capacity(n);
            let ring_start = (src_vert_count + generated.len()) as u32;

            for (i, corner) in corners.iter().enumerate() {
                generated.push(BevelVertex {
                    source: corner.source,
                    ring,
                    face_normal: corner.face_normal,
                    miter_dir: corner.miter_dir,
                    miter_scale: corner.miter_scale,
                    max_offset: corner.max_offset,
                });
                curr_ring.push(ring_start + i as u32);
            }

            for i in 0..n {
                let v0 = prev_ring[i];
                let v1 = prev_ring[(i + 1) % n];
                let iv1 = curr_ring[(i + 1) % n];
                let iv0 = curr_ring[i];
                output_loops.extend_from_slice(&[v0, v1, iv1, iv0]);
                output_face_counts.push(4);
            }

            prev_ring = curr_ring;
        }

        output_loops.extend_from_slice(&prev_ring);
        output_face_counts.push(n as u32);
    }

    let mut boundary_displacements = Vec::new();
    for (&source, &(normal_sum, max_offset, count)) in &boundary_map {
        let avg_normal = (normal_sum / count as f32).normalize_or_zero();
        boundary_displacements.push(BoundaryDisplacement {
            source,
            displacement_dir: -avg_normal, // Inward / backward into mesh
            max_offset,
        });
    }

    BevelPlan {
        key,
        src_vert_count,
        segments,
        boundary_displacements,
        generated,
        output_loops,
        output_face_counts,
    }
}

pub fn apply_bevel_plan_full(
    plan: &BevelPlan,
    src_positions: &[Vec3A],
    mesh: &mut Mesh,
    amount: f32,
    clamp_overlap: bool,
    profile: f32,
) {
    mesh.loops_mut().clone_from(&plan.output_loops);
    mesh.face_counts_mut().clone_from(&plan.output_face_counts);

    let total = plan.src_vert_count + plan.generated.len();
    mesh.positions_mut().resize(total, Vec3A::ZERO);

    let copy_len = plan.src_vert_count.min(src_positions.len());
    mesh.positions_mut()[..copy_len].copy_from_slice(&src_positions[..copy_len]);

    apply_bevel_generated_positions(
        plan,
        src_positions,
        mesh.positions_mut(),
        amount,
        clamp_overlap,
        profile,
    );

    mesh.rebuild_derived();
}

pub fn apply_bevel_plan_positions_only(
    plan: &BevelPlan,
    src_positions: &[Vec3A],
    mesh: &mut Mesh,
    amount: f32,
    clamp_overlap: bool,
    profile: f32,
) {
    let total = plan.src_vert_count + plan.generated.len();
    let out_positions = mesh.positions_update_mut();
    out_positions.resize(total, Vec3A::ZERO);

    let copy_len = plan.src_vert_count.min(src_positions.len());
    out_positions[..copy_len].copy_from_slice(&src_positions[..copy_len]);

    apply_bevel_generated_positions(
        plan,
        src_positions,
        out_positions,
        amount,
        clamp_overlap,
        profile,
    );

    mesh.mark_positions_dirty();
}

fn apply_bevel_generated_positions(
    plan: &BevelPlan,
    src_positions: &[Vec3A],
    out_positions: &mut Vec<Vec3A>,
    amount: f32,
    clamp_overlap: bool,
    profile: f32,
) {
    // 1. Sink the original boundary vertices into the mesh to slope adjacent faces
    for bd in &plan.boundary_displacements {
        let d = if clamp_overlap {
            amount.min(bd.max_offset)
        } else {
            amount
        }
        .max(0.0);

        if let Some(slot) = out_positions.get_mut(bd.source as usize) {
            // Apply negative depth directly to the original vertices
            *slot += bd.displacement_dir * d;
        }
    }

    // 2. Build the rings relative to the pre-displacement original positions
    for (i, gv) in plan.generated.iter().enumerate() {
        let src_idx = gv.source as usize;
        let base = src_positions.get(src_idx).copied().unwrap_or(Vec3A::ZERO);

        let d = if clamp_overlap {
            amount.min(gv.max_offset)
        } else {
            amount
        }
        .max(0.0);

        let alpha = gv.ring as f32 / plan.segments as f32;
        let (inset_curve, depth_curve) = bevel_profile_arc(alpha, profile);

        // Map depth_curve [0.0..1.0] -> [-1.0..0.0]
        // This ensures the rings bridge smoothly from the sunken boundary (-1.0) up to the flat cap (0.0)
        let depth_frac = depth_curve - 1.0;

        let inset = gv.miter_dir * (d * gv.miter_scale * inset_curve);
        let depth = gv.face_normal * (d * depth_frac);

        if let Some(slot) = out_positions.get_mut(plan.src_vert_count + i) {
            *slot = base + inset + depth;
        }
    }
}
