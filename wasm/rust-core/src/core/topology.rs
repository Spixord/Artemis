use crate::core::mesh::Mesh;

#[derive(Debug, Clone)]
pub struct Topology {
    pub edge_pairs: Vec<u32>,
    pub edge_faces: Vec<i32>,
    pub face_to_edge: Vec<u32>,
    pub vertex_face_offsets: Vec<u32>,
    pub vertex_faces: Vec<u32>,
    pub edge_boundary_flags: Vec<u8>,
    pub face_centers: Vec<f32>,
    pub face_normals: Vec<f32>,
    pub triangle_face_id: Vec<u32>,
    pub face_ids: Vec<u32>,
    pub vertex_count: usize,
    pub edge_count: usize,
    pub face_count: usize,
}

impl Topology {
    pub fn build_from_mesh(m: &Mesh) -> Self {
        use std::collections::HashMap;

        let vertex_count = m.positions.len() / 3;
        let face_count = m.face_counts.len();

        // Build edges map and collect per-vertex face counts in single pass
        let mut edges_map = HashMap::<u64, usize>::new(); // edge -> first edge_id
        let mut edge_pairs = Vec::new();
        let mut edge_faces = Vec::new();
        let mut vertex_face_counts = vec![0usize; vertex_count];

        let mut loop_offset = 0;
        for (face_id, &face_size) in m.face_counts.iter().enumerate() {
            let k = face_size as usize;
            if k < 3 {
                loop_offset += k;
                continue;
            }

            // Count this face for each vertex
            for i in 0..k {
                let v = m.loops[loop_offset + i] as usize;
                if v < vertex_count {
                    vertex_face_counts[v] += 1;
                }
            }

            // Process edges of this face
            for i in 0..k {
                let v0 = m.loops[loop_offset + i];
                let v1 = m.loops[loop_offset + ((i + 1) % k)];

                // Validate indices before using
                if v0 as usize >= vertex_count || v1 as usize >= vertex_count {
                    continue;
                }

                let (mn, mx) = if v0 < v1 { (v0, v1) } else { (v1, v0) };
                let key = ((mn as u64) << 32) | (mx as u64);

                match edges_map.get(&key) {
                    Some(&edge_id) => {
                        // Second face for this edge
                        edge_faces[edge_id * 2 + 1] = face_id as i32;
                    }
                    None => {
                        // First face for this edge
                        let edge_id = edge_pairs.len() / 2;
                        edges_map.insert(key, edge_id);
                        edge_pairs.push(mn);
                        edge_pairs.push(mx);
                        edge_faces.push(face_id as i32);
                        edge_faces.push(-1); // boundary until second face found
                    }
                }
            }
            loop_offset += k;
        }

        let edge_count = edge_pairs.len() / 2;

        // Step 2: Build vertex_face_offsets via prefix sum
        let mut vertex_face_offsets = Vec::with_capacity(vertex_count + 1);
        vertex_face_offsets.push(0);
        for &count in &vertex_face_counts {
            vertex_face_offsets.push(vertex_face_offsets.last().unwrap() + count as u32);
        }

        // Step 3: Fill vertex_faces in second pass
        let total_vertex_faces = vertex_face_offsets[vertex_count] as usize;
        let mut vertex_faces = vec![0u32; total_vertex_faces];
        let mut vertex_face_cursors = vertex_face_offsets[..vertex_count].to_vec();

        loop_offset = 0;
        for (face_id, &face_size) in m.face_counts.iter().enumerate() {
            let k = face_size as usize;
            if k < 3 {
                loop_offset += k;
                continue;
            }

            for i in 0..k {
                let v = m.loops[loop_offset + i] as usize;
                if v < vertex_count {
                    let cursor = vertex_face_cursors[v] as usize;
                    vertex_faces[cursor] = face_id as u32;
                    vertex_face_cursors[v] += 1;
                }
            }
            loop_offset += k;
        }

        // Step 4: Compute boundary flags
        let mut edge_boundary_flags = vec![0u8; edge_count];
        for i in 0..edge_count {
            if edge_faces[i * 2 + 1] == -1 {
                edge_boundary_flags[i] = 1;
            }
        }

        // Step 5: Compute face centers and normals
        let mut face_centers = Vec::with_capacity(face_count * 3);
        let mut face_normals = Vec::with_capacity(face_count * 3);

        loop_offset = 0;
        for &face_size in &m.face_counts {
            let k = face_size as usize;
            if k < 3 {
                // Degenerate face
                face_centers.extend_from_slice(&[0.0, 0.0, 0.0]);
                face_normals.extend_from_slice(&[0.0, 0.0, 1.0]);
                loop_offset += k;
                continue;
            }

            // Compute centroid
            let mut cx = 0.0f32;
            let mut cy = 0.0f32;
            let mut cz = 0.0f32;

            for i in 0..k {
                let v = m.loops[loop_offset + i] as usize * 3;
                if v + 2 < m.positions.len() {
                    cx += m.positions[v];
                    cy += m.positions[v + 1];
                    cz += m.positions[v + 2];
                }
            }

            let inv_k = 1.0 / k as f32;
            face_centers.push(cx * inv_k);
            face_centers.push(cy * inv_k);
            face_centers.push(cz * inv_k);

            // Compute normal via cross product of first two edges
            if k >= 3 {
                let v0 = m.loops[loop_offset] as usize * 3;
                let v1 = m.loops[loop_offset + 1] as usize * 3;
                let v2 = m.loops[loop_offset + 2] as usize * 3;

                if v2 + 2 < m.positions.len() {
                    let e1x = m.positions[v1] - m.positions[v0];
                    let e1y = m.positions[v1 + 1] - m.positions[v0 + 1];
                    let e1z = m.positions[v1 + 2] - m.positions[v0 + 2];

                    let e2x = m.positions[v2] - m.positions[v0];
                    let e2y = m.positions[v2 + 1] - m.positions[v0 + 1];
                    let e2z = m.positions[v2 + 2] - m.positions[v0 + 2];

                    let nx = e1y * e2z - e1z * e2y;
                    let ny = e1z * e2x - e1x * e2z;
                    let nz = e1x * e2y - e1y * e2x;

                    let len = (nx * nx + ny * ny + nz * nz).sqrt();
                    if len > 1e-8 {
                        face_normals.push(nx / len);
                        face_normals.push(ny / len);
                        face_normals.push(nz / len);
                    } else {
                        face_normals.extend_from_slice(&[0.0, 0.0, 1.0]);
                    }
                } else {
                    face_normals.extend_from_slice(&[0.0, 0.0, 1.0]);
                }
            } else {
                face_normals.extend_from_slice(&[0.0, 0.0, 1.0]);
            }

            loop_offset += k;
        }

        let mut edge_id_map: HashMap<u64, usize> = HashMap::with_capacity(edge_count);
        for eid in 0..edge_count {
            let a = edge_pairs[eid * 2] as u64;
            let b = edge_pairs[eid * 2 + 1] as u64;
            let key = (a << 32) | b;
            edge_id_map.insert(key, eid);
        }

        // map each triangle to original face id
        let tri_count = m.triangles.len() / 3;
        let mut triangle_face_id = Vec::with_capacity(tri_count);
        {
            let mut loops_offset = 0usize;
            for (face_id, &face_size) in m.face_counts.iter().enumerate() {
                let k = face_size as usize;
                if k < 3 {
                    loops_offset += k;
                    continue;
                }
                let triangles_for_face = k.saturating_sub(2);
                for _ in 0..triangles_for_face {
                    triangle_face_id.push(face_id as u32);
                }
                loops_offset += k;
            }
            // If triangulate_mesh was used, lengths should match tri_count.
            if triangle_face_id.len() != tri_count {
                // Fallback: if mismatch, fill remaining with face id 0 to keep lengths consistent
                triangle_face_id.resize(tri_count, 0);
            }
        }

        let mut face_ids = Vec::with_capacity(face_count);
        for i in 0..face_count {
            face_ids.push(i as u32);
        }

        // Build face_to_edge per triangle (3 edge IDs per triangle).
        // If an edge lookup fails use u32::MAX as sentinel.
        let mut face_to_edge = Vec::with_capacity(tri_count * 3);
        for ti in 0..tri_count {
            let vi = ti * 3;
            let v0 = m.triangles[vi] as u64;
            let v1 = m.triangles[vi + 1] as u64;
            let v2 = m.triangles[vi + 2] as u64;

            let edges = [
                {
                    let (mn, mx) = if v0 < v1 { (v0, v1) } else { (v1, v0) };
                    (mn << 32) | mx
                },
                {
                    let (mn, mx) = if v1 < v2 { (v1, v2) } else { (v2, v1) };
                    (mn << 32) | mx
                },
                {
                    let (mn, mx) = if v2 < v0 { (v2, v0) } else { (v0, v2) };
                    (mn << 32) | mx
                },
            ];

            for &key in &edges {
                match edge_id_map.get(&key) {
                    Some(&eid) => face_to_edge.push(eid as u32),
                    None => face_to_edge.push(u32::MAX),
                }
            }
        }

        Self {
            edge_pairs,
            edge_faces,
            face_to_edge,
            vertex_face_offsets,
            vertex_faces,
            edge_boundary_flags,
            face_centers,
            face_normals,
            triangle_face_id,
            face_ids,
            edge_count,
            face_count,
            vertex_count,
        }
    }
}
