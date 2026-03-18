// use crate::core::domains::modeling::prelude::{MeshSnapshot, OpCtx, Scope, Selection};
// use crate::core::domains::modeling::preview::{PreviewMode, PreviewResult};
// use crate::core::domains::modeling::traits::Op;
// use crate::core::domains::modeling::utils::{vec3_add, vec3_normalize, vec3_scale};
// use crate::core::topology::Id;
// use serde::{Deserialize, Serialize};
// use std::collections::{HashMap, HashSet};
//
// #[derive(Debug, Clone, Serialize, Deserialize)]
// pub enum ExtrudeMode {
//     VertexNormal,
//     Axis([f32; 3]),
//     GlobalX,
//     GlobalY,
//     GlobalZ,
// }
//
// impl ExtrudeMode {
//     fn to_axis(&self) -> Option<[f32; 3]> {
//         match self {
//             ExtrudeMode::Axis(v) => Some(*v),
//             ExtrudeMode::GlobalX => Some([1.0, 0.0, 0.0]),
//             ExtrudeMode::GlobalY => Some([0.0, 1.0, 0.0]),
//             ExtrudeMode::GlobalZ => Some([0.0, 0.0, 1.0]),
//             _ => None,
//         }
//     }
// }
//
// fn default_mode() -> ExtrudeMode {
//     ExtrudeMode::VertexNormal
// }
//
// #[derive(Debug, Clone, Serialize, Deserialize)]
// pub struct ExtrudeParams {
//     pub distance: f32,
//     #[serde(default = "default_mode")]
//     pub mode: ExtrudeMode,
//     pub create_caps: bool,
//     pub merge_distance: f32,
// }
//
// impl Default for ExtrudeParams {
//     fn default() -> Self {
//         ExtrudeParams {
//             distance: 1.0,
//             mode: default_mode(),
//             create_caps: true,
//             merge_distance: 0.0,
//         }
//     }
// }
//
// pub struct ExtrudeOp;
//
// impl Op for ExtrudeOp {
//     fn name(&self) -> &'static str {
//         "extrude"
//     }
//
//     fn execute(
//         &self,
//         ctx: &mut OpCtx,
//         sel: &Selection,
//         params_json: &str,
//     ) -> Result<MeshSnapshot, String> {
//         let params: ExtrudeParams = serde_json::from_str(params_json)
//             .map_err(|e| format!("Invalid extrude params: {}", e))?;
//         extrude_faces_snapshot(ctx, sel, params)
//     }
//
//     fn execute_preview(
//         &self,
//         ctx: &mut OpCtx,
//         sel: &Selection,
//         params_json: &str,
//         _mode: PreviewMode,
//         sequence: u32,
//     ) -> Result<PreviewResult, String> {
//         let params: ExtrudeParams = serde_json::from_str(params_json)
//             .map_err(|e| format!("Invalid extrude params: {}", e))?;
//
//         // Execute on the (cloned) mesh in ctx
//         let snapshot = extrude_faces_snapshot(ctx, sel, params)?;
//
//         // For extrude, topology always changes
//         Ok(PreviewResult::from_snapshot(snapshot, sequence, 0))
//     }
//
//     fn supports_preview(&self) -> bool {
//         true
//     }
// }
//
// /// Build a full MeshSnapshot representing the mesh after extruding the selected faces.
// /// This function reads from ctx.mesh but does not mutate it.
// pub fn extrude_faces_snapshot(
//     ctx: &mut OpCtx,
//     sel: &Selection,
//     params: ExtrudeParams,
// ) -> Result<MeshSnapshot, String> {
//     if sel.scope != Scope::Face {
//         return Err("extrude requires Face scope".to_string());
//     }
//     if sel.handles.is_empty() {
//         return Err("Selection is empty".to_string());
//     }
//
//     // Read-only aliases
//     let mesh = &ctx.mesh;
//     let positions = mesh.positions();
//     let normals = mesh.normals();
//     let uvs = mesh.uvs();
//     let loops = mesh.loops();
//     let face_counts = mesh.face_counts();
//
//     if positions.len() % 3 != 0 {
//         return Err("positions length not multiple of 3".to_string());
//     }
//
//     // Build face->verts map and loop offsets
//     let mut face_verts_map: HashMap<Id, Vec<Id>> = HashMap::new();
//     let mut loop_offsets: HashMap<Id, usize> = HashMap::new();
//     let mut loop_cursor = 0usize;
//     for (fi, &fc) in face_counts.iter().enumerate() {
//         let fid = fi as Id;
//         loop_offsets.insert(fid, loop_cursor);
//         let mut verts = Vec::with_capacity(fc as usize);
//         for i in 0..(fc as usize) {
//             if loop_cursor + i >= loops.len() {
//                 return Err(format!("loop index out of bounds for face {}", fi));
//             }
//             verts.push(loops[loop_cursor + i]);
//         }
//         face_verts_map.insert(fid, verts);
//         loop_cursor += fc as usize;
//     }
//
//     // Validate selected faces
//     let mut faces: Vec<Id> = sel.handles.clone();
//     faces.sort_unstable();
//     faces.dedup();
//     for &f in &faces {
//         if !face_verts_map.contains_key(&f) {
//             return Err(format!("Face {} not present", f));
//         }
//     }
//
//     // Build list of all faces and compute their normals (we need normals for copying unchanged faces)
//     let all_face_ids: Vec<Id> = (0..face_counts.len()).map(|i| i as Id).collect();
//     let all_face_normals = compute_face_normals_ngon(&all_face_ids, &face_verts_map, positions)?;
//
//     // Compute face normals for selected faces (subset)
//     let mut face_normals: HashMap<Id, [f32; 3]> = HashMap::new();
//     for &f in &faces {
//         if let Some(n) = all_face_normals.get(&f) {
//             face_normals.insert(f, *n);
//         }
//     }
//
//     // Compute per-vertex normals for extrusion direction if using vertex normal mode
//     let axis_opt = params.mode.to_axis();
//     let mut vertex_normals: HashMap<Id, [f32; 3]> = HashMap::new();
//     if axis_opt.is_none() {
//         // gather vertex ids in selection
//         let mut vset: HashSet<Id> = HashSet::new();
//         for &f in &faces {
//             for &v in &face_verts_map[&f] {
//                 vset.insert(v);
//             }
//         }
//         let mut vlist: Vec<Id> = vset.into_iter().collect();
//         vlist.sort_unstable();
//         for &vid in &vlist {
//             let mut acc = [0.0f32; 3];
//             let mut cnt = 0usize;
//             for &f in &faces {
//                 let verts = &face_verts_map[&f];
//                 if verts.contains(&vid) {
//                     let n = face_normals.get(&f).unwrap();
//                     acc[0] += n[0];
//                     acc[1] += n[1];
//                     acc[2] += n[2];
//                     cnt += 1;
//                 }
//             }
//             let avg = if cnt > 0 {
//                 vec3_normalize([
//                     acc[0] / cnt as f32,
//                     acc[1] / cnt as f32,
//                     acc[2] / cnt as f32,
//                 ])
//             } else {
//                 [0.0, 1.0, 0.0]
//             };
//             vertex_normals.insert(vid, avg);
//         }
//     } else {
//         let a = vec3_normalize(axis_opt.unwrap());
//         let mut vset: HashSet<Id> = HashSet::new();
//         for &f in &faces {
//             for &v in &face_verts_map[&f] {
//                 vset.insert(v);
//             }
//         }
//         for v in vset {
//             vertex_normals.insert(v, a);
//         }
//     }
//
//     // Start snapshot: keep vertex arrays (positions/normals) but rebuild loops/face_counts/uvs excluding selected faces.
//     let mut out_positions = positions.to_vec();
//     let mut out_normals = normals.to_vec();
//     let mut out_loops: Vec<u32> = Vec::new();
//     let mut out_face_counts: Vec<u32> = Vec::new();
//     let mut out_uvs: Vec<f32> = Vec::new();
//     // per-loop normals (keeps flat shading when we expand)
//     let mut out_loop_normals: Vec<[f32; 3]> = Vec::new();
//
//     let selected_set: HashSet<Id> = faces.iter().copied().collect();
//
//     // Copy original faces that are NOT selected into out_loops/out_uvs/out_face_counts.
//     for fid in 0..face_counts.len() {
//         let fid_id = fid as Id;
//         if selected_set.contains(&fid_id) {
//             continue; // remove original selected face
//         }
//         let fc = face_counts[fid];
//         let base = *loop_offsets.get(&fid_id).unwrap_or(&0usize);
//         // compute face normal for this face
//         let face_n = all_face_normals
//             .get(&fid_id)
//             .copied()
//             .unwrap_or([0.0, 1.0, 0.0]);
//         for i in 0..(fc as usize) {
//             let loop_vid = loops[base + i];
//             out_loops.push(loop_vid);
//             // copy UV if present
//             let src_uv_idx = (base + i) * 2;
//             if src_uv_idx + 1 < uvs.len() {
//                 out_uvs.push(uvs[src_uv_idx]);
//                 out_uvs.push(uvs[src_uv_idx + 1]);
//             } else {
//                 out_uvs.push(0.0);
//                 out_uvs.push(0.0);
//             }
//             // for original unselected faces prefer flat face normal (mesh likely had duplicated verts per face)
//             out_loop_normals.push(face_n);
//         }
//         out_face_counts.push(fc);
//     }
//
//     // map (face, corner_idx) -> new_vid for inner cap verts
//     let mut corner_new_vids: HashMap<(Id, usize), Id> = HashMap::new();
//     let mut next_new_vid = out_positions.len() / 3; // base_new_vid
//
//     // 1) create inner cap vertices (extruded) -- set their normals to face normal for flat cap shading
//     for &face in &faces {
//         let verts = face_verts_map.get(&face).unwrap();
//         let face_n = *face_normals.get(&face).unwrap();
//         for (i, &old_vid) in verts.iter().enumerate() {
//             let ob = old_vid as usize * 3;
//             if ob + 2 >= positions.len() {
//                 return Err(format!("vertex {} pos out of bounds", old_vid));
//             }
//             let old_pos = [positions[ob], positions[ob + 1], positions[ob + 2]];
//             // use vertex normal only to compute offset when in VertexNormal mode,
//             // but store the cap vertex normal as face normal for flat shading.
//             let motion_dir = if let Some(vn) = vertex_normals.get(&old_vid) {
//                 *vn
//             } else {
//                 face_n
//             };
//             let offset = vec3_scale(motion_dir, params.distance);
//             let new_pos = vec3_add(old_pos, offset);
//
//             out_positions.push(new_pos[0]);
//             out_positions.push(new_pos[1]);
//             out_positions.push(new_pos[2]);
//
//             // ensure out_normals capacity and set to face normal (flat cap)
//             if out_normals.len() < (next_new_vid + 1) * 3 {
//                 out_normals.resize((next_new_vid + 1) * 3, 0.0);
//             }
//             out_normals[(next_new_vid) * 3 + 0] = face_n[0];
//             out_normals[(next_new_vid) * 3 + 1] = face_n[1];
//             out_normals[(next_new_vid) * 3 + 2] = face_n[2];
//
//             corner_new_vids.insert((face, i), next_new_vid as Id);
//             next_new_vid += 1;
//         }
//     }
//
//     // Keep a map face -> cap_uv_start (per-loop index) so side quads can sample inner cap UVs.
//     let mut cap_uv_start: HashMap<Id, usize> = HashMap::new();
//
//     if params.create_caps {
//         for &face in &faces {
//             let verts = face_verts_map.get(&face).unwrap();
//             // record starting per-loop UV index for this cap
//             let cap_start_per_loop = out_uvs.len() / 2;
//             cap_uv_start.insert(face, cap_start_per_loop);
//
//             if let Some(&face_loop_start) = loop_offsets.get(&face) {
//                 for i in 0..verts.len() {
//                     let new_vid = *corner_new_vids.get(&(face, i)).unwrap();
//                     out_loops.push(new_vid);
//                     // copy original loop UV if present
//                     let src_uv_idx = (face_loop_start + i) * 2;
//                     if src_uv_idx + 1 < uvs.len() {
//                         out_uvs.push(uvs[src_uv_idx]);
//                         out_uvs.push(uvs[src_uv_idx + 1]);
//                     } else {
//                         out_uvs.push(0.0);
//                         out_uvs.push(0.0);
//                     }
//                     // cap loop normal = face normal
//                     let face_n = *face_normals.get(&face).unwrap();
//                     out_loop_normals.push(face_n);
//                 }
//                 out_face_counts.push(verts.len() as u32);
//             } else {
//                 for i in 0..verts.len() {
//                     let new_vid = *corner_new_vids.get(&(face, i)).unwrap();
//                     out_loops.push(new_vid);
//                     out_uvs.push(0.0);
//                     out_uvs.push(0.0);
//                     out_loop_normals.push(*face_normals.get(&face).unwrap());
//                 }
//                 out_face_counts.push(verts.len() as u32);
//             }
//         }
//     }
//
//     // 3) create side quads for boundary edges
//     for &face in &faces {
//         let verts = face_verts_map.get(&face).unwrap();
//         let n = verts.len();
//
//         for i in 0..n {
//             let v0 = verts[i];
//             let v1 = verts[(i + 1) % n];
//             if is_edge_boundary_ngon(v0, v1, face, &selected_set, &face_verts_map)? {
//                 let inner0 = *corner_new_vids.get(&(face, i)).unwrap();
//                 let inner1 = *corner_new_vids.get(&(face, (i + 1) % n)).unwrap();
//
//                 let outer0 = next_new_vid as Id;
//                 next_new_vid += 1;
//                 let outer1 = next_new_vid as Id;
//                 next_new_vid += 1;
//
//                 // Get positions for all four corners
//                 let ob0 = v0 as usize * 3;
//                 let ob1 = v1 as usize * 3;
//                 let p_outer0 = [positions[ob0], positions[ob0 + 1], positions[ob0 + 2]];
//                 let p_outer1 = [positions[ob1], positions[ob1 + 1], positions[ob1 + 2]];
//
//                 // Get inner (extruded) positions
//                 let ib0 = inner0 as usize * 3;
//                 let ib1 = inner1 as usize * 3;
//                 let p_inner0 = [
//                     out_positions[ib0],
//                     out_positions[ib0 + 1],
//                     out_positions[ib0 + 2],
//                 ];
//                 let p_inner1 = [
//                     out_positions[ib1],
//                     out_positions[ib1 + 1],
//                     out_positions[ib1 + 2],
//                 ];
//
//                 // Append outer positions
//                 out_positions.push(p_outer0[0]);
//                 out_positions.push(p_outer0[1]);
//                 out_positions.push(p_outer0[2]);
//                 out_positions.push(p_outer1[0]);
//                 out_positions.push(p_outer1[1]);
//                 out_positions.push(p_outer1[2]);
//
//                 // *** COMPUTE PROPER SIDE FACE NORMAL FROM QUAD GEOMETRY ***
//                 let side_normal = compute_quad_normal(p_outer0, p_outer1, p_inner1, p_inner0);
//
//                 // Ensure normals capacity and set all 4 quad vertices to computed normal
//                 if out_normals.len() < (outer1 as usize + 1) * 3 {
//                     out_normals.resize((outer1 as usize + 1) * 3, 0.0);
//                 }
//                 out_normals[(outer0 as usize) * 3 + 0] = side_normal[0];
//                 out_normals[(outer0 as usize) * 3 + 1] = side_normal[1];
//                 out_normals[(outer0 as usize) * 3 + 2] = side_normal[2];
//                 out_normals[(outer1 as usize) * 3 + 0] = side_normal[0];
//                 out_normals[(outer1 as usize) * 3 + 1] = side_normal[1];
//                 out_normals[(outer1 as usize) * 3 + 2] = side_normal[2];
//
//                 // Add quad loops: outer0, outer1, inner1, inner0
//                 out_loops.push(outer0);
//                 out_loops.push(outer1);
//                 out_loops.push(inner1);
//                 out_loops.push(inner0);
//
//                 // *** FIX UV MAPPING: Use edge length-based parametrization for side faces ***
//                 // Compute edge length of the boundary edge
//                 let edge_len = [
//                     p_outer1[0] - p_outer0[0],
//                     p_outer1[1] - p_outer0[1],
//                     p_outer1[2] - p_outer0[2],
//                 ];
//                 let edge_dist = (edge_len[0] * edge_len[0]
//                     + edge_len[1] * edge_len[1]
//                     + edge_len[2] * edge_len[2])
//                     .sqrt();
//
//                 // Compute extrusion distance
//                 let extrude_vec = [
//                     p_inner0[0] - p_outer0[0],
//                     p_inner0[1] - p_outer0[1],
//                     p_inner0[2] - p_outer0[2],
//                 ];
//                 let extrude_dist = (extrude_vec[0] * extrude_vec[0]
//                     + extrude_vec[1] * extrude_vec[1]
//                     + extrude_vec[2] * extrude_vec[2])
//                     .sqrt();
//
//                 // Normalize distances to 0..1 for UV space (scale by some reasonable factor)
//                 let norm_scale = 1.0 / (edge_dist + extrude_dist).max(0.0001);
//                 let u_scale = edge_dist * norm_scale;
//                 let v_scale = extrude_dist * norm_scale;
//
//                 // Generate UVs for the quad: outer0, outer1, inner1, inner0
//                 out_uvs.push(0.0); // outer0 UV: (0, 0)
//                 out_uvs.push(0.0);
//                 out_uvs.push(u_scale); // outer1 UV: (scaled_edge, 0)
//                 out_uvs.push(0.0);
//                 out_uvs.push(u_scale); // inner1 UV: (scaled_edge, scaled_extrude)
//                 out_uvs.push(v_scale);
//                 out_uvs.push(0.0); // inner0 UV: (0, scaled_extrude)
//                 out_uvs.push(v_scale);
//
//                 // Per-loop normals for the quad = computed side normal for flat shading
//                 out_loop_normals.push(side_normal);
//                 out_loop_normals.push(side_normal);
//                 out_loop_normals.push(side_normal);
//                 out_loop_normals.push(side_normal);
//
//                 out_face_counts.push(4);
//             }
//         }
//     }
//
//     // ---------- Final: expand loops -> unique per-loop vertices so UVs and normals line up ----------
//     let loop_count = out_loops.len();
//     let mut expanded_positions: Vec<f32> = Vec::with_capacity(loop_count * 3);
//     let mut expanded_normals: Vec<f32> = Vec::with_capacity(loop_count * 3);
//     let mut expanded_uvs: Vec<f32> = Vec::with_capacity(loop_count * 2);
//
//     for li in 0..loop_count {
//         let src_vid = out_loops[li] as usize;
//         let pbase = src_vid * 3;
//         if pbase + 2 < out_positions.len() {
//             expanded_positions.push(out_positions[pbase]);
//             expanded_positions.push(out_positions[pbase + 1]);
//             expanded_positions.push(out_positions[pbase + 2]);
//         } else {
//             expanded_positions.push(0.0);
//             expanded_positions.push(0.0);
//             expanded_positions.push(0.0);
//         }
//
//         // use per-loop normal if available, else fallback to vertex normal
//         if li < out_loop_normals.len() {
//             let ln = out_loop_normals[li];
//             expanded_normals.push(ln[0]);
//             expanded_normals.push(ln[1]);
//             expanded_normals.push(ln[2]);
//         } else if pbase + 2 < out_normals.len() {
//             expanded_normals.push(out_normals[pbase]);
//             expanded_normals.push(out_normals[pbase + 1]);
//             expanded_normals.push(out_normals[pbase + 2]);
//         } else {
//             expanded_normals.push(0.0);
//             expanded_normals.push(1.0);
//             expanded_normals.push(0.0);
//         }
//
//         let uv_base = li * 2;
//         if uv_base + 1 < out_uvs.len() {
//             expanded_uvs.push(out_uvs[uv_base]);
//             expanded_uvs.push(out_uvs[uv_base + 1]);
//         } else {
//             expanded_uvs.push(0.0);
//             expanded_uvs.push(0.0);
//         }
//     }
//
//     // Build triangle indices by triangulating faces using loop ordering.
//     let mut indices: Vec<u32> = Vec::new();
//     let mut loop_offset = 0usize;
//     for &count in &out_face_counts {
//         let k = count as usize;
//         if k >= 3 {
//             let base = loop_offset as u32;
//             for i in 1..(k - 1) {
//                 indices.push(base);
//                 indices.push(base + i as u32);
//                 indices.push(base + (i as u32) + 1);
//             }
//         }
//         loop_offset += k;
//     }
//
//     // loops for snapshot become identity mapping 0..loop_count-1 because we expanded
//     let final_loops: Vec<u32> = (0..loop_count as u32).collect();
//
//     let snapshot = MeshSnapshot {
//         positions: expanded_positions,
//         normals: expanded_normals,
//         uvs: expanded_uvs,
//         indices,
//         loops: final_loops,
//         face_counts: out_face_counts,
//     };
//
//     Ok(snapshot)
// }
//
// fn compute_face_normals_ngon(
//     faces: &[Id],
//     face_verts_map: &HashMap<Id, Vec<Id>>,
//     positions: &[f32],
// ) -> Result<HashMap<Id, [f32; 3]>, String> {
//     let mut normals = HashMap::new();
//     for &face in faces {
//         let verts = face_verts_map
//             .get(&face)
//             .ok_or_else(|| format!("missing verts for face {}", face))?;
//         if verts.len() < 3 {
//             return Err(format!("face {} has <3 verts", face));
//         }
//         let p0 = get_pos(verts[0], positions)?;
//         let p1 = get_pos(verts[1], positions)?;
//         let p2 = get_pos(verts[2], positions)?;
//         let u = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
//         let v = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
//         let n = [
//             u[1] * v[2] - u[2] * v[1],
//             u[2] * v[0] - u[0] * v[2],
//             u[0] * v[1] - u[1] * v[0],
//         ];
//         normals.insert(face, vec3_normalize(n));
//     }
//     Ok(normals)
// }
//
// fn compute_quad_normal(p0: [f32; 3], p1: [f32; 3], p2: [f32; 3], p3: [f32; 3]) -> [f32; 3] {
//     // Compute normal from quad using two triangles: (p0,p1,p2) and (p0,p2,p3)
//     let u = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
//     let v = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
//     let n = [
//         u[1] * v[2] - u[2] * v[1],
//         u[2] * v[0] - u[0] * v[2],
//         u[0] * v[1] - u[1] * v[0],
//     ];
//     vec3_normalize(n)
// }
//
// fn get_pos(vid: Id, positions: &[f32]) -> Result<[f32; 3], String> {
//     let base = vid as usize * 3;
//     if base + 2 >= positions.len() {
//         return Err(format!("vertex {} pos out of bounds", vid));
//     }
//     Ok([positions[base], positions[base + 1], positions[base + 2]])
// }
//
// fn is_edge_boundary_ngon(
//     v0: Id,
//     v1: Id,
//     current_face: Id,
//     selected_set: &HashSet<Id>,
//     face_verts_map: &HashMap<Id, Vec<Id>>,
// ) -> Result<bool, String> {
//     // If any other selected face contains the directed edge v0->v1 then it's NOT a boundary.
//     for &other in selected_set.iter() {
//         if other == current_face {
//             continue;
//         }
//         if let Some(verts) = face_verts_map.get(&other) {
//             let n = verts.len();
//             for i in 0..n {
//                 if verts[i] == v0 && verts[(i + 1) % n] == v1 {
//                     return Ok(false);
//                 }
//             }
//         }
//     }
//     Ok(true)
// }
