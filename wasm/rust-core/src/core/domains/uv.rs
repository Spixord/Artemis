use crate::core::domains::modeling::prelude::MeshSnapshot;
use crate::core::mesh::Mesh;
use std::f32::consts::PI;

#[derive(Debug, Clone, Copy)]
pub enum UVProjection {
    PlanarXY,
    PlanarXZ,
    PlanarYZ,
    Box,
    Equirectangular,
    Cylinder,
}

/// Compute per-loop UVs for the entire mesh and return a snapshot
/// where `uvs` is replaced by per-loop UVs (flattened u,v pairs).
/// Other arrays are copied from the source mesh.
pub fn compute_uvs_snapshot(mesh: &Mesh, projection: UVProjection) -> MeshSnapshot {
    let mut snap = MeshSnapshot::default();

    snap.positions = mesh.positions().to_vec();
    snap.normals = mesh.normals().to_vec();
    snap.indices = mesh.triangles().to_vec();
    snap.loops = mesh.loops().to_vec();
    snap.face_counts = mesh.face_counts().to_vec();

    let vcount = mesh.vertex_count();
    if vcount == 0 {
        return snap;
    }

    // gather vertex positions
    let mut pos_v: Vec<[f32; 3]> = Vec::with_capacity(vcount);
    for i in 0..vcount {
        let b = i * 3;
        pos_v.push([
            mesh.positions()[b],
            mesh.positions()[b + 1],
            mesh.positions()[b + 2],
        ]);
    }

    // compute bounding box & range
    let mut min = pos_v[0];
    let mut max = pos_v[0];
    for p in &pos_v {
        min = [min[0].min(p[0]), min[1].min(p[1]), min[2].min(p[2])];
        max = [max[0].max(p[0]), max[1].max(p[1]), max[2].max(p[2])];
    }
    let mut range = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
    for r in &mut range {
        if *r <= 1e-8 {
            *r = 1.0;
        }
    }

    // compute per-vertex base UVs
    let mut per_vertex_uv: Vec<[f32; 2]> = vec![[0.0; 2]; vcount];

    match projection {
        UVProjection::PlanarXY => {
            for (i, p) in pos_v.iter().enumerate() {
                per_vertex_uv[i] = [(p[0] - min[0]) / range[0], (p[1] - min[1]) / range[1]];
            }
        }
        UVProjection::PlanarXZ => {
            for (i, p) in pos_v.iter().enumerate() {
                per_vertex_uv[i] = [(p[0] - min[0]) / range[0], (p[2] - min[2]) / range[2]];
            }
        }
        UVProjection::PlanarYZ => {
            for (i, p) in pos_v.iter().enumerate() {
                per_vertex_uv[i] = [(p[1] - min[1]) / range[1], (p[2] - min[2]) / range[2]];
            }
        }
        UVProjection::Box => {
            // build per-vertex normals (fallback to mesh.normals if present)
            let normals = if mesh.normals().len() / 3 == vcount {
                let mut ns = Vec::with_capacity(vcount);
                for i in 0..vcount {
                    let b = i * 3;
                    ns.push([
                        mesh.normals()[b],
                        mesh.normals()[b + 1],
                        mesh.normals()[b + 2],
                    ]);
                }
                ns
            } else {
                vec![[0.0, 0.0, 1.0]; vcount]
            };
            for (i, p) in pos_v.iter().enumerate() {
                let n = normals[i];
                let (nx, ny, nz) = (n[0].abs(), n[1].abs(), n[2].abs());
                let (u, v) = if nx >= ny && nx >= nz {
                    ((p[2] - min[2]) / range[2], (p[1] - min[1]) / range[1])
                } else if ny >= nz {
                    ((p[0] - min[0]) / range[0], (p[2] - min[2]) / range[2])
                } else {
                    ((p[0] - min[0]) / range[0], (p[1] - min[1]) / range[1])
                };
                per_vertex_uv[i] = [u.clamp(0.0, 1.0), v.clamp(0.0, 1.0)];
            }
        }
        UVProjection::Equirectangular => {
            compute_spherical_uvs(&pos_v, &mut per_vertex_uv);
        }
        UVProjection::Cylinder => {
            for (i, p) in pos_v.iter().enumerate() {
                let u = (p[2].atan2(p[0]) / (2.0 * PI)) + 0.5;
                let v = ((p[1] - min[1]) / range[1]).clamp(0.0, 1.0);
                per_vertex_uv[i] = [u, v];
            }
        }
    }

    // map per-vertex uvs to per-loop uvs
    let loop_count = mesh.loops().len();
    let mut per_loop_uv: Vec<[f32; 2]> = vec![[0.0; 2]; loop_count];
    for (li, &v) in mesh.loops().iter().enumerate() {
        let vi = v as usize;
        if vi < vcount {
            per_loop_uv[li] = per_vertex_uv[vi];
        }
    }

    // seam fix for spherical/cylindrical projections
    if matches!(
        projection,
        UVProjection::Equirectangular | UVProjection::Cylinder
    ) {
        fix_seams_on_loops(&mut per_loop_uv, mesh);
        wrap_uvs_on_loops(&mut per_loop_uv);
    }

    // flatten and place into snapshot
    snap.uvs = Vec::with_capacity(per_loop_uv.len() * 2);
    for uv in per_loop_uv {
        snap.uvs.push(uv[0]);
        snap.uvs.push(uv[1]);
    }

    snap
}

fn compute_spherical_uvs(pos: &[[f32; 3]], uvs: &mut [[f32; 2]]) {
    for (i, p) in pos.iter().enumerate() {
        let len = (p[0] * p[0] + p[1] * p[1] + p[2] * p[2]).sqrt();
        if len < 1e-8 {
            uvs[i] = [0.5, 0.5];
            continue;
        }
        let n = [p[0] / len, p[1] / len, p[2] / len];
        let u = (n[2].atan2(n[0]) / (2.0 * PI)) + 0.5;
        let v = 0.5 - (n[1].asin() / PI);
        uvs[i] = [u, v.clamp(0.0, 1.0)];
    }
}

fn fix_seams_on_loops(per_loop_uv: &mut [[f32; 2]], mesh: &Mesh) {
    let mut loop_offset = 0usize;
    for &count in mesh.face_counts() {
        let k = count as usize;
        if k < 3 {
            loop_offset += k;
            continue;
        }
        let base = loop_offset;
        for i in 1..(k - 1) {
            let ia = base;
            let ib = base + i;
            let ic = base + i + 1;
            if ia >= per_loop_uv.len() || ib >= per_loop_uv.len() || ic >= per_loop_uv.len() {
                continue;
            }
            let ua = per_loop_uv[ia][0];
            let ub = per_loop_uv[ib][0];
            let uc = per_loop_uv[ic][0];
            let min_u = ua.min(ub).min(uc);
            let max_u = ua.max(ub).max(uc);
            if max_u - min_u > 0.5 {
                if ua < 0.5 {
                    per_loop_uv[ia][0] += 1.0;
                }
                if ub < 0.5 {
                    per_loop_uv[ib][0] += 1.0;
                }
                if uc < 0.5 {
                    per_loop_uv[ic][0] += 1.0;
                }
            }
        }
        loop_offset += k;
    }
}

fn wrap_uvs_on_loops(uvs: &mut [[f32; 2]]) {
    for uv in uvs.iter_mut() {
        uv[0] = uv[0] - uv[0].floor();
    }
}
