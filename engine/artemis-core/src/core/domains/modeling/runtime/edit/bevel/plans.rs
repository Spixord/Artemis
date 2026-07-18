use crate::core::resources::mesh::Mesh;
use crate::core::resources::topology::{Id, Topology};
use glam::Vec3A;
use std::collections::HashSet;

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct BevelPlanKey {
    pub src_topology_version: u32,
    pub selection_fingerprint: u64,
    pub element_type: u8,
    pub clamp_overlap: bool,
    pub segments: u32,
}

#[derive(Debug, Clone)]
pub struct BevelPlan {
    pub key: BevelPlanKey,
    pub src_vert_count: usize,

    pub new_vert_sources: Vec<u32>,
    pub face_normals: Vec<Vec3A>,
    pub miter_dirs: Vec<Vec3A>,
    pub miter_scales: Vec<f32>,
    pub max_offsets: Vec<f32>,
    pub ring_t: Vec<f32>,

    pub output_loops: Vec<u32>,
    pub output_face_counts: Vec<u32>,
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

    let mut new_vert_sources: Vec<u32> = Vec::new();
    let mut face_normals: Vec<Vec3A> = Vec::new();
    let mut miter_dirs: Vec<Vec3A> = Vec::new();
    let mut miter_scales: Vec<f32> = Vec::new();
    let mut max_offsets: Vec<f32> = Vec::new();
    let mut ring_t: Vec<f32> = Vec::new();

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

        let (face_normal, face_center) = {
            let fn_ = face_normals_cache
                .and_then(|ns| ns.get(face_id as usize).copied())
                .unwrap_or_else(|| Vec3A::Y);

            let mut center = Vec3A::ZERO;
            let mut count = 0usize;
            for &v in &verts {
                if let Some(p) = positions.get(v as usize).copied() {
                    center += p;
                    count += 1;
                }
            }
            if count > 0 {
                center /= count as f32;
            }
            (fn_, center)
        };

        let mut rings: Vec<Vec<u32>> = Vec::with_capacity(segments as usize);

        for s in 0..segments {
            let t = (s + 1) as f32 / segments as f32;
            let start = src_vert_count + new_vert_sources.len();
            let mut ring = Vec::with_capacity(n);

            for i in 0..n {
                let v = verts[i];
                let prev = verts[(i + n - 1) % n];
                let next = verts[(i + 1) % n];

                let p = positions.get(v as usize).copied().unwrap_or(Vec3A::ZERO);
                let prev_p = positions.get(prev as usize).copied().unwrap_or(p);
                let next_p = positions.get(next as usize).copied().unwrap_or(p);

                let to_prev = prev_p - p;
                let to_next = next_p - p;

                let prev_len = to_prev.length();
                let next_len = to_next.length();
                if prev_len < 1e-7 || next_len < 1e-7 {
                    continue;
                }

                let e_prev = to_prev / prev_len;
                let e_next = to_next / next_len;

                let mut miter_dir = unit_or(e_prev + e_next, face_normal.cross(e_prev));
                if miter_dir.length_squared() < 1e-12 {
                    miter_dir = face_normal.cross(Vec3A::X);
                }
                if miter_dir.length_squared() < 1e-12 {
                    miter_dir = face_normal;
                }

                // Force inward direction on the face plane.
                if miter_dir.dot(face_center - p) < 0.0 {
                    miter_dir = -miter_dir;
                }

                let denom = e_prev.dot(miter_dir).abs().max(1e-4);
                let miter_scale = 1.0 / denom;

                // Safety clamp so the bevel does not collapse on short edges.
                let clamp_len = 0.5 * prev_len.min(next_len);

                new_vert_sources.push(v);
                face_normals.push(-face_normal);
                miter_dirs.push(miter_dir.normalize_or_zero());
                miter_scales.push(miter_scale);
                max_offsets.push(clamp_len.max(0.0));
                ring_t.push(t);

                ring.push((start + i) as u32);
            }

            rings.push(ring);
        }

        let mut prev_ring: Vec<u32> = verts.clone();

        for ring in &rings {
            for i in 0..n {
                let v0 = prev_ring[i];
                let v1 = prev_ring[(i + 1) % n];
                let iv1 = ring[(i + 1) % n];
                let iv0 = ring[i];
                output_loops.extend_from_slice(&[v0, v1, iv1, iv0]);
                output_face_counts.push(4);
            }
            prev_ring = ring.clone();
        }

        if let Some(last_ring) = rings.last() {
            output_loops.extend_from_slice(last_ring);
            output_face_counts.push(n as u32);
        }
    }

    BevelPlan {
        key,
        src_vert_count,
        new_vert_sources,
        face_normals,
        miter_dirs,
        miter_scales,
        max_offsets,
        ring_t,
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

    let total = plan.src_vert_count + plan.new_vert_sources.len();
    mesh.positions_mut().resize(total, Vec3A::ZERO);

    let copy_len = plan.src_vert_count.min(src_positions.len());
    mesh.positions_mut()[..copy_len].copy_from_slice(&src_positions[..copy_len]);

    apply_bevel_cap_positions(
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
    let copy_len = plan.src_vert_count.min(src_positions.len());
    let out_positions = mesh.positions_update_mut();
    out_positions[..copy_len].copy_from_slice(&src_positions[..copy_len]);

    apply_bevel_cap_positions(
        plan,
        src_positions,
        out_positions,
        amount,
        clamp_overlap,
        profile,
    );

    mesh.mark_positions_dirty();
}

fn apply_bevel_cap_positions(
    plan: &BevelPlan,
    src_positions: &[Vec3A],
    out_positions: &mut Vec<Vec3A>,
    amount: f32,
    clamp_overlap: bool,
    profile: f32,
) {
    let profile = profile.clamp(0.0, 1.0);

    for i in 0..plan.new_vert_sources.len() {
        let src_idx = plan.new_vert_sources[i] as usize;
        let base = src_positions.get(src_idx).copied().unwrap_or(Vec3A::ZERO);

        let d = if clamp_overlap {
            amount.min(plan.max_offsets[i])
        } else {
            amount
        }
        .max(0.0);

        let miter_dir = plan.miter_dirs[i];
        let t = plan.ring_t[i];
        let curve = bevel_profile_t(t, profile);

        let miter_w = curve;

        let offset = miter_dir * (d * plan.miter_scales[i] * miter_w);

        if let Some(slot) = out_positions.get_mut(plan.src_vert_count + i) {
            *slot = base + offset;
        }
    }
}
