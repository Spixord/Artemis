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

pub fn compute_uvs(mesh: &mut Mesh, projection: UVProjection) {
    let vcount = mesh.vertex_count();
    if vcount == 0 {
        return;
    }
    // ensure uvs buffer sized
    mesh.uvs.clear();
    mesh.uvs.resize(vcount * 2, 0.0);

    let mut pos: Vec<[f32; 3]> = Vec::with_capacity(vcount);
    for p in mesh.positions.chunks(3) {
        pos.push([p[0], p[1], p[2]]);
    }
    let mut nrm: Vec<[f32; 3]> = Vec::with_capacity(vcount);
    if mesh.normals.len() / 3 == vcount {
        for n in mesh.normals.chunks(3) {
            nrm.push([n[0], n[1], n[2]]);
        }
    } else {
        // fallback: compute per-triangle flat normals using triangles if available
        nrm.resize(vcount, [0.0, 0.0, 1.0]);
    }

    // compute bbox for mapping coordinates into 0..1
    let mut min = pos[0];
    let mut max = pos[0];
    for p in &pos {
        min[0] = min[0].min(p[0]);
        min[1] = min[1].min(p[1]);
        min[2] = min[2].min(p[2]);
        max[0] = max[0].max(p[0]);
        max[1] = max[1].max(p[1]);
        max[2] = max[2].max(p[2]);
    }
    let mut range = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
    // avoid zero-range
    for r in &mut range {
        if *r <= 1e-8 {
            *r = 1.0;
        }
    }

    match projection {
        UVProjection::PlanarXY => {
            for (i, p) in pos.iter().enumerate() {
                let u = (p[0] - min[0]) / range[0];
                let v = (p[1] - min[1]) / range[1];
                mesh.uvs[i * 2 + 0] = u;
                mesh.uvs[i * 2 + 1] = v;
            }
        }
        UVProjection::PlanarXZ => {
            for (i, p) in pos.iter().enumerate() {
                let u = (p[0] - min[0]) / range[0];
                let v = (p[2] - min[2]) / range[2];
                mesh.uvs[i * 2 + 0] = u;
                mesh.uvs[i * 2 + 1] = v;
            }
        }
        UVProjection::PlanarYZ => {
            for (i, p) in pos.iter().enumerate() {
                let u = (p[1] - min[1]) / range[1];
                let v = (p[2] - min[2]) / range[2];
                mesh.uvs[i * 2 + 0] = u;
                mesh.uvs[i * 2 + 1] = v;
            }
        }
        UVProjection::Box => {
            // Use vertex normal dominant axis to choose the planar mapping per-vertex.
            for (i, p) in pos.iter().enumerate() {
                let nx = nrm[i][0].abs();
                let ny = nrm[i][1].abs();
                let nz = nrm[i][2].abs();
                let (u, v) = if nx >= ny && nx >= nz {
                    // X-dominant -> project on Z (u) and Y (v)
                    (((p[2] - min[2]) / range[2]), ((p[1] - min[1]) / range[1]))
                } else if ny >= nx && ny >= nz {
                    (((p[0] - min[0]) / range[0]), ((p[2] - min[2]) / range[2]))
                } else {
                    (((p[0] - min[0]) / range[0]), ((p[1] - min[1]) / range[1]))
                };
                mesh.uvs[i * 2 + 0] = u.clamp(0.0, 1.0);
                mesh.uvs[i * 2 + 1] = v.clamp(0.0, 1.0);
            }
        }
        UVProjection::Equirectangular => {
            for (i, p) in pos.iter().enumerate() {
                let x = p[0];
                let y = p[1];
                let z = p[2];
                let len = (x * x + y * y + z * z).sqrt();
                if len < 1e-8 {
                    mesh.uvs[i * 2 + 0] = 0.5;
                    mesh.uvs[i * 2 + 1] = 0.5;
                    continue;
                }
                let nx = x / len;
                let ny = y / len;
                let nz = z / len;

                // longitude from X axis towards Z axis
                let u = (nz.atan2(nx) / (2.0 * PI)) + 0.5;
                // latitude mapping (north pole -> v ~ 0)
                let v = 0.5 - (ny.asin() / PI);

                mesh.uvs[i * 2 + 0] = u;
                mesh.uvs[i * 2 + 1] = v.clamp(0.0, 1.0);
            }

            // seam fix assumes mesh.triangles exists and contains triangle indices.
            fix_seams(mesh);

            // normalize u into 0..1 range
            for i in 0..mesh.vertex_count() {
                mesh.uvs[i * 2 + 0] = mesh.uvs[i * 2 + 0] - mesh.uvs[i * 2 + 0].floor();
            }
        }
        UVProjection::Cylinder => {
            for (i, p) in pos.iter().enumerate() {
                let x = p[0];
                let y = p[1];
                let z = p[2];
                let u = (z.atan2(x) / (2.0 * std::f32::consts::PI)) + 0.5;
                let v = (y - min[1]) / range[1];
                mesh.uvs[i * 2 + 0] = u;
                mesh.uvs[i * 2 + 1] = v.clamp(0.0, 1.0);
            }
            fix_seams(mesh);
            for i in 0..mesh.vertex_count() {
                mesh.uvs[i * 2 + 0] = mesh.uvs[i * 2 + 0] - mesh.uvs[i * 2 + 0].floor();
            }
        }
    }
}

/// If triangles cross the u=0/1 seam, shift small u's by +1 so interpolation is correct.
fn fix_seams(mesh: &mut Mesh) {
    let tris = &mesh.triangles;
    for t in tris.chunks(3) {
        if t.len() < 3 {
            continue;
        }
        let ia = t[0] as usize;
        let ib = t[1] as usize;
        let ic = t[2] as usize;
        let ua = mesh.uvs[ia * 2 + 0];
        let ub = mesh.uvs[ib * 2 + 0];
        let uc = mesh.uvs[ic * 2 + 0];
        let min_u = ua.min(ub).min(uc);
        let max_u = ua.max(ub).max(uc);
        if max_u - min_u > 0.5 {
            if ua < 0.5 {
                mesh.uvs[ia * 2 + 0] += 1.0;
            }
            if ub < 0.5 {
                mesh.uvs[ib * 2 + 0] += 1.0;
            }
            if uc < 0.5 {
                mesh.uvs[ic * 2 + 0] += 1.0;
            }
        }
    }
}
