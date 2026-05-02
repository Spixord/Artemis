use crate::core::mesh::Mesh;
use crate::core::nodes::gpu::context::utils::Aabb;
use crate::core::nodes::types::OpCode;
use crate::core::resources::pools::MeshHandle;
use crate::core::runtime::executor::handler::OpFrame;
use crate::core::runtime::types::Tape;
use crate::request_mesh_buffers;
use bytemuck::{Pod, Zeroable};
use glam::{Vec2, Vec3A};
use std::f32::consts::{PI, TAU};

#[repr(C)]
#[derive(Clone, Copy, Pod, Zeroable)]
pub struct CubeParams {
    pub size: f32,
}

#[repr(C)]
#[derive(Clone, Copy, Pod, Zeroable)]
pub struct PlaneParams {
    pub width: f32,
    pub height: f32,
    pub x_segments: u32,
    pub y_segments: u32,
}

#[repr(C)]
#[derive(Clone, Copy, Pod, Zeroable)]
pub struct SphereParams {
    pub radius: f32,
    pub u_segments: u32,
    pub v_segments: u32,
    pub _pad: u32,
}

#[repr(C)]
#[derive(Clone, Copy, Pod, Zeroable)]
pub struct CylinderParams {
    pub top_radius: f32,
    pub bottom_radius: f32,
    pub height: f32,
    pub segments: u32,
}

#[repr(C)]
#[derive(Clone, Copy, Pod, Zeroable)]
pub struct TorusParams {
    pub major_radius: f32,
    pub minor_radius: f32,
    pub radial_segments: u32,
    pub tubular_segments: u32,
}

fn sync_mesh(
    mesh: &mut Mesh,
    positions: Vec<Vec3A>,
    normals: Vec<Vec3A>,
    uvs: Vec<Vec2>,
    loops: Vec<u32>,
    face_counts: Vec<u32>,
) {
    mesh.replace_geometry(positions, normals, uvs, loops, face_counts);
    mesh.rebuild_derived();
}

fn ensure_pinned_output_mesh(
    frame: &mut OpFrame,
    tape: &Tape,
    op_idx: usize,
    out_reg: usize,
) -> MeshHandle {
    let mesh_handle = frame.ensure_output_mesh(out_reg);

    let output_base = tape.output_base[op_idx] as usize;
    if let Some(&owner_node_id) = tape.output_owner.get(output_base) {
        let (resources, runtime) = frame.resources_runtime_mut();
        if let Some(object_handle) = runtime.object_for_node(owner_node_id) {
            resources
                .values_mut()
                .set_object_handle(out_reg, object_handle);
        }
    }

    mesh_handle
}

pub fn generate_cube_handler(op_idx: usize, tape: &Tape, frame: &mut OpFrame) {
    let size = read_f32(tape, op_idx, 0, 2.0);
    let out_reg = tape.outputs[tape.output_base[op_idx] as usize] as usize;
    let mesh_handle = ensure_pinned_output_mesh(frame, tape, op_idx, out_reg);

    request_mesh_buffers(mesh_handle.0, 24, 36);

    if let Some(gpu_ctx) = frame.ctx_mut().gpu.as_mut() {
        let params = CubeParams { size };
        gpu_ctx.dispatch_geometry(
            OpCode::GenerateCube,
            bytemuck::bytes_of(&params),
            mesh_handle,
        );

        let half = size * 0.5;
        let e = Vec3A::splat(half);
        gpu_ctx.set_mesh_aabb(mesh_handle, Aabb { min: -e, max: e });
    }

    if let Some(mesh) = frame.resources_mut().mesh_pool_mut().get_mut(mesh_handle) {
        let half = size * 0.5;

        let positions = vec![
            Vec3A::new(-half, -half, half),
            Vec3A::new(half, -half, half),
            Vec3A::new(half, half, half),
            Vec3A::new(-half, half, half),
            Vec3A::new(half, -half, -half),
            Vec3A::new(-half, -half, -half),
            Vec3A::new(-half, half, -half),
            Vec3A::new(half, half, -half),
            Vec3A::new(-half, -half, -half),
            Vec3A::new(-half, -half, half),
            Vec3A::new(-half, half, half),
            Vec3A::new(-half, half, -half),
            Vec3A::new(half, -half, half),
            Vec3A::new(half, -half, -half),
            Vec3A::new(half, half, -half),
            Vec3A::new(half, half, half),
            Vec3A::new(-half, half, half),
            Vec3A::new(half, half, half),
            Vec3A::new(half, half, -half),
            Vec3A::new(-half, half, -half),
            Vec3A::new(-half, -half, -half),
            Vec3A::new(half, -half, -half),
            Vec3A::new(half, -half, half),
            Vec3A::new(-half, -half, half),
        ];

        let normals = vec![Vec3A::new(0.0, 0.0, 1.0); 4]
            .into_iter()
            .chain(vec![Vec3A::new(0.0, 0.0, -1.0); 4])
            .chain(vec![Vec3A::new(-1.0, 0.0, 0.0); 4])
            .chain(vec![Vec3A::new(1.0, 0.0, 0.0); 4])
            .chain(vec![Vec3A::new(0.0, 1.0, 0.0); 4])
            .chain(vec![Vec3A::new(0.0, -1.0, 0.0); 4])
            .collect::<Vec<_>>();

        let uvs = (0..6)
            .flat_map(|_| {
                [
                    Vec2::new(0.0, 0.0),
                    Vec2::new(1.0, 0.0),
                    Vec2::new(1.0, 1.0),
                    Vec2::new(0.0, 1.0),
                ]
            })
            .collect::<Vec<_>>();

        let loops = (0u32..6)
            .flat_map(|f| {
                let b = f * 4;
                [b, b + 1, b + 2, b + 3]
            })
            .collect::<Vec<_>>();

        let face_counts = vec![4; 6];

        sync_mesh(mesh, positions, normals, uvs, loops, face_counts);
    }
}

pub fn generate_plane_handler(op_idx: usize, tape: &Tape, frame: &mut OpFrame) {
    let width = read_f32(tape, op_idx, 0, 2.0);
    let height = read_f32(tape, op_idx, 1, 2.0);
    let x_segments = read_u32(tape, op_idx, 2, 1).max(1);
    let y_segments = read_u32(tape, op_idx, 3, 1).max(1);

    let out_reg = tape.outputs[tape.output_base[op_idx] as usize] as usize;
    let mesh_handle = ensure_pinned_output_mesh(frame, tape, op_idx, out_reg);

    let num_quads = x_segments * y_segments;
    let vertex_count = num_quads * 4;
    let index_count = num_quads * 6;
    request_mesh_buffers(mesh_handle.0, vertex_count, index_count);

    if let Some(gpu_ctx) = frame.ctx_mut().gpu.as_mut() {
        let params = PlaneParams {
            width,
            height,
            x_segments,
            y_segments,
        };
        gpu_ctx.dispatch_geometry(
            OpCode::GeneratePlane,
            bytemuck::bytes_of(&params),
            mesh_handle,
        );
        gpu_ctx.set_mesh_aabb(
            mesh_handle,
            Aabb {
                min: Vec3A::new(-width * 0.5, 0.0, -height * 0.5),
                max: Vec3A::new(width * 0.5, 0.0, height * 0.5),
            },
        );
    }

    if let Some(mesh) = frame.resources_mut().mesh_pool_mut().get_mut(mesh_handle) {
        let cap = (num_quads * 4) as usize;
        let mut positions = Vec::with_capacity(cap);
        let mut normals = Vec::with_capacity(cap);
        let mut uvs = Vec::with_capacity(cap);
        let mut loops = Vec::with_capacity(cap);
        let mut face_counts = Vec::with_capacity(num_quads as usize);

        let dx = width / x_segments as f32;
        let dz = height / y_segments as f32;

        for yi in 0..y_segments {
            for xi in 0..x_segments {
                let x0 = -width * 0.5 + xi as f32 * dx;
                let x1 = x0 + dx;
                let z0 = -height * 0.5 + yi as f32 * dz;
                let z1 = z0 + dz;

                let base = (yi * x_segments + xi) * 4;

                positions.push(Vec3A::new(x0, 0.0, z0));
                positions.push(Vec3A::new(x1, 0.0, z0));
                positions.push(Vec3A::new(x1, 0.0, z1));
                positions.push(Vec3A::new(x0, 0.0, z1));

                for _ in 0..4 {
                    normals.push(Vec3A::new(0.0, 1.0, 0.0));
                }

                let u0 = xi as f32 / x_segments as f32;
                let u1 = (xi + 1) as f32 / x_segments as f32;
                let v0 = yi as f32 / y_segments as f32;
                let v1 = (yi + 1) as f32 / y_segments as f32;
                uvs.push(Vec2::new(u0, v0));
                uvs.push(Vec2::new(u1, v0));
                uvs.push(Vec2::new(u1, v1));
                uvs.push(Vec2::new(u0, v1));

                loops.extend_from_slice(&[base, base + 1, base + 2, base + 3]);
                face_counts.push(4u32);
            }
        }

        sync_mesh(mesh, positions, normals, uvs, loops, face_counts);
    }
}

pub fn generate_sphere_handler(op_idx: usize, tape: &Tape, frame: &mut OpFrame) {
    let radius = read_f32(tape, op_idx, 0, 1.0);
    let u_segments = read_u32(tape, op_idx, 1, 24).max(3);
    let v_segments = read_u32(tape, op_idx, 2, 16).max(2);

    let out_reg = tape.outputs[tape.output_base[op_idx] as usize] as usize;
    let mesh_handle = ensure_pinned_output_mesh(frame, tape, op_idx, out_reg);

    let num_quads = u_segments * v_segments;
    let vertex_count = num_quads * 4;
    let index_count = num_quads * 6;
    request_mesh_buffers(mesh_handle.0, vertex_count, index_count);

    if let Some(gpu_ctx) = frame.ctx_mut().gpu.as_mut() {
        let params = SphereParams {
            radius,
            u_segments,
            v_segments,
            _pad: 0,
        };
        gpu_ctx.dispatch_geometry(
            OpCode::GenerateSphere,
            bytemuck::bytes_of(&params),
            mesh_handle,
        );
        gpu_ctx.set_mesh_aabb(
            mesh_handle,
            Aabb {
                min: Vec3A::splat(-radius),
                max: Vec3A::splat(radius),
            },
        );
    }

    if let Some(mesh) = frame.resources_mut().mesh_pool_mut().get_mut(mesh_handle) {
        let cap = (num_quads * 4) as usize;
        let mut positions = Vec::with_capacity(cap);
        let mut normals = Vec::with_capacity(cap);
        let mut uvs = Vec::with_capacity(cap);
        let mut loops = Vec::with_capacity(cap);
        let mut face_counts = Vec::with_capacity(num_quads as usize);

        let sph = |theta: f32, phi: f32| {
            Vec3A::new(
                theta.sin() * phi.cos() * radius,
                theta.cos() * radius,
                theta.sin() * phi.sin() * radius,
            )
        };

        for vi in 0..v_segments {
            for ui in 0..u_segments {
                let theta0 = vi as f32 * PI / v_segments as f32;
                let theta1 = (vi + 1) as f32 * PI / v_segments as f32;
                let phi0 = ui as f32 * TAU / u_segments as f32;
                let phi1 = (ui + 1) as f32 * TAU / u_segments as f32;

                let p0 = sph(theta0, phi0); // top-left
                let p1 = sph(theta0, phi1); // top-right
                let p2 = sph(theta1, phi1); // bottom-right
                let p3 = sph(theta1, phi0); // bottom-left

                let centroid = (p0 + p1 + p2 + p3) * 0.25;
                let face_normal = if centroid.length_squared() > 1e-10 {
                    centroid.normalize()
                } else {
                    // Degenerate quad at a pole — fall back to pole axis.
                    if vi == 0 { Vec3A::Y } else { Vec3A::NEG_Y }
                };

                let base = (vi * u_segments + ui) * 4;
                positions.extend_from_slice(&[p0, p1, p2, p3]);
                for _ in 0..4 {
                    normals.push(face_normal);
                }

                let u0 = ui as f32 / u_segments as f32;
                let u1 = (ui + 1) as f32 / u_segments as f32;
                let v0 = vi as f32 / v_segments as f32;
                let v1 = (vi + 1) as f32 / v_segments as f32;
                uvs.push(Vec2::new(u0, v0));
                uvs.push(Vec2::new(u1, v0));
                uvs.push(Vec2::new(u1, v1));
                uvs.push(Vec2::new(u0, v1));

                loops.extend_from_slice(&[base, base + 1, base + 2, base + 3]);
                face_counts.push(4u32);
            }
        }

        sync_mesh(mesh, positions, normals, uvs, loops, face_counts);
    }
}

pub fn generate_cylinder_handler(op_idx: usize, tape: &Tape, frame: &mut OpFrame) {
    let top_radius = read_f32(tape, op_idx, 0, 1.0);
    let bottom_radius = read_f32(tape, op_idx, 1, 1.0);
    let height = read_f32(tape, op_idx, 2, 2.0);
    let segments = read_u32(tape, op_idx, 3, 24).max(3);

    let out_reg = tape.outputs[tape.output_base[op_idx] as usize] as usize;
    let mesh_handle = ensure_pinned_output_mesh(frame, tape, op_idx, out_reg);

    let vertex_count = segments * 10;
    let index_count = segments * 12;
    request_mesh_buffers(mesh_handle.0, vertex_count, index_count);

    if let Some(gpu_ctx) = frame.ctx_mut().gpu.as_mut() {
        let params = CylinderParams {
            top_radius,
            bottom_radius,
            height,
            segments,
        };
        gpu_ctx.dispatch_geometry(
            OpCode::GenerateCylinder,
            bytemuck::bytes_of(&params),
            mesh_handle,
        );
        let r = top_radius.max(bottom_radius);
        let half = height * 0.5;
        gpu_ctx.set_mesh_aabb(
            mesh_handle,
            Aabb {
                min: Vec3A::new(-r, -half, -r),
                max: Vec3A::new(r, half, r),
            },
        );
    }

    if let Some(mesh) = frame.resources_mut().mesh_pool_mut().get_mut(mesh_handle) {
        let (positions, normals, uvs, loops, face_counts) =
            build_cylinder(top_radius, bottom_radius, height, segments);
        sync_mesh(mesh, positions, normals, uvs, loops, face_counts);
    }
}

pub fn generate_cone_handler(op_idx: usize, tape: &Tape, frame: &mut OpFrame) {
    let radius = read_f32(tape, op_idx, 0, 1.0);
    let height = read_f32(tape, op_idx, 1, 2.0);
    let segments = read_u32(tape, op_idx, 2, 24).max(3);

    let top_radius = 0.0f32;
    let bottom_radius = radius;

    let out_reg = tape.outputs[tape.output_base[op_idx] as usize] as usize;
    let mesh_handle = ensure_pinned_output_mesh(frame, tape, op_idx, out_reg);

    let vertex_count = segments * 10;
    let index_count = segments * 12;
    request_mesh_buffers(mesh_handle.0, vertex_count, index_count);

    if let Some(gpu_ctx) = frame.ctx_mut().gpu.as_mut() {
        let params = CylinderParams {
            top_radius,
            bottom_radius,
            height,
            segments,
        };
        gpu_ctx.dispatch_geometry(
            OpCode::GenerateCone,
            bytemuck::bytes_of(&params),
            mesh_handle,
        );
        let half = height * 0.5;
        gpu_ctx.set_mesh_aabb(
            mesh_handle,
            Aabb {
                min: Vec3A::new(-radius, -half, -radius),
                max: Vec3A::new(radius, half, radius),
            },
        );
    }

    if let Some(mesh) = frame.resources_mut().mesh_pool_mut().get_mut(mesh_handle) {
        let (positions, normals, uvs, loops, face_counts) =
            build_cylinder(top_radius, bottom_radius, height, segments);
        sync_mesh(mesh, positions, normals, uvs, loops, face_counts);
    }
}

pub fn generate_torus_handler(op_idx: usize, tape: &Tape, frame: &mut OpFrame) {
    let major_radius = read_f32(tape, op_idx, 0, 1.0);
    let minor_radius = read_f32(tape, op_idx, 1, 0.25);
    let radial_segments = read_u32(tape, op_idx, 2, 24).max(3);
    let tubular_segments = read_u32(tape, op_idx, 3, 16).max(3);

    let out_reg = tape.outputs[tape.output_base[op_idx] as usize] as usize;
    let mesh_handle = ensure_pinned_output_mesh(frame, tape, op_idx, out_reg);

    let num_quads = radial_segments * tubular_segments;
    let vertex_count = num_quads * 4;
    let index_count = num_quads * 6;
    request_mesh_buffers(mesh_handle.0, vertex_count, index_count);

    if let Some(gpu_ctx) = frame.ctx_mut().gpu.as_mut() {
        let params = TorusParams {
            major_radius,
            minor_radius,
            radial_segments,
            tubular_segments,
        };
        gpu_ctx.dispatch_geometry(
            OpCode::GenerateTorus,
            bytemuck::bytes_of(&params),
            mesh_handle,
        );
        let outer = major_radius + minor_radius;
        gpu_ctx.set_mesh_aabb(
            mesh_handle,
            Aabb {
                min: Vec3A::splat(-outer),
                max: Vec3A::splat(outer),
            },
        );
    }

    if let Some(mesh) = frame.resources_mut().mesh_pool_mut().get_mut(mesh_handle) {
        let cap = (num_quads * 4) as usize;
        let mut positions = Vec::with_capacity(cap);
        let mut normals = Vec::with_capacity(cap);
        let mut uvs = Vec::with_capacity(cap);
        let mut loops = Vec::with_capacity(cap);
        let mut face_counts = Vec::with_capacity(num_quads as usize);

        // phi   = angle around the torus ring
        // theta = angle around the tube cross-section
        let torus_pt = |phi: f32, theta: f32| {
            Vec3A::new(
                (major_radius + minor_radius * theta.cos()) * phi.cos(),
                minor_radius * theta.sin(),
                (major_radius + minor_radius * theta.cos()) * phi.sin(),
            )
        };

        for ri in 0..radial_segments {
            for ti in 0..tubular_segments {
                let phi0 = ri as f32 * TAU / radial_segments as f32;
                let phi1 = (ri + 1) as f32 * TAU / radial_segments as f32;
                let theta0 = ti as f32 * TAU / tubular_segments as f32;
                let theta1 = (ti + 1) as f32 * TAU / tubular_segments as f32;

                let p0 = torus_pt(phi0, theta0);
                let p1 = torus_pt(phi1, theta0);
                let p2 = torus_pt(phi1, theta1);
                let p3 = torus_pt(phi0, theta1);

                // Flat face normal via cross product of quad diagonals.
                let face_normal = (p2 - p0).cross(p3 - p1).normalize();

                let base = (ri * tubular_segments + ti) * 4;
                positions.extend_from_slice(&[p0, p1, p2, p3]);
                for _ in 0..4 {
                    normals.push(face_normal);
                }

                let u0 = ri as f32 / radial_segments as f32;
                let u1 = (ri + 1) as f32 / radial_segments as f32;
                let v0 = ti as f32 / tubular_segments as f32;
                let v1 = (ti + 1) as f32 / tubular_segments as f32;
                uvs.push(Vec2::new(u0, v0));
                uvs.push(Vec2::new(u1, v0));
                uvs.push(Vec2::new(u1, v1));
                uvs.push(Vec2::new(u0, v1));

                loops.extend_from_slice(&[base, base + 1, base + 2, base + 3]);
                face_counts.push(4u32);
            }
        }

        sync_mesh(mesh, positions, normals, uvs, loops, face_counts);
    }
}

fn build_cylinder(
    top_radius: f32,
    bottom_radius: f32,
    height: f32,
    segments: u32,
) -> (Vec<Vec3A>, Vec<Vec3A>, Vec<Vec2>, Vec<u32>, Vec<u32>) {
    let segs = segments as usize;
    let half = height * 0.5;

    let total_verts = segs * 10;
    let total_faces = segs * 3;

    let mut positions = Vec::with_capacity(total_verts);
    let mut normals = Vec::with_capacity(total_verts);
    let mut uvs = Vec::with_capacity(total_verts);
    let mut loops = Vec::with_capacity(total_verts);
    let mut face_counts = Vec::with_capacity(total_faces);

    for i in 0..segs {
        let a0 = i as f32 * TAU / segs as f32;
        let a1 = (i + 1) as f32 * TAU / segs as f32;

        let p_bl = Vec3A::new(bottom_radius * a0.cos(), -half, bottom_radius * a0.sin());
        let p_br = Vec3A::new(bottom_radius * a1.cos(), -half, bottom_radius * a1.sin());
        let p_tr = Vec3A::new(top_radius * a1.cos(), half, top_radius * a1.sin());
        let p_tl = Vec3A::new(top_radius * a0.cos(), half, top_radius * a0.sin());

        let face_normal = (p_br - p_bl).cross(p_tl - p_bl).normalize();

        let base = (i * 4) as u32;
        positions.extend_from_slice(&[p_bl, p_br, p_tr, p_tl]);
        for _ in 0..4 {
            normals.push(face_normal);
        }

        let u0 = i as f32 / segs as f32;
        let u1 = (i + 1) as f32 / segs as f32;
        uvs.push(Vec2::new(u0, 0.0));
        uvs.push(Vec2::new(u1, 0.0));
        uvs.push(Vec2::new(u1, 1.0));
        uvs.push(Vec2::new(u0, 1.0));

        loops.extend_from_slice(&[base, base + 1, base + 2, base + 3]);
        face_counts.push(4u32);
    }

    let bot_normal = Vec3A::new(0.0, -1.0, 0.0);
    let center_bot = Vec3A::new(0.0, -half, 0.0);
    for i in 0..segs {
        let a0 = i as f32 * TAU / segs as f32;
        let a1 = (i + 1) as f32 * TAU / segs as f32;
        let p0 = Vec3A::new(bottom_radius * a0.cos(), -half, bottom_radius * a0.sin());
        let p1 = Vec3A::new(bottom_radius * a1.cos(), -half, bottom_radius * a1.sin());

        let base = (segs * 4 + i * 3) as u32;
        positions.extend_from_slice(&[center_bot, p1, p0]);
        for _ in 0..3 {
            normals.push(bot_normal);
        }

        uvs.push(Vec2::new(0.5, 0.5));
        uvs.push(Vec2::new(0.5 + 0.5 * a1.cos(), 0.5 - 0.5 * a1.sin()));
        uvs.push(Vec2::new(0.5 + 0.5 * a0.cos(), 0.5 - 0.5 * a0.sin()));

        loops.extend_from_slice(&[base, base + 1, base + 2]);
        face_counts.push(3u32);
    }

    let top_normal = Vec3A::new(0.0, 1.0, 0.0);
    let center_top = Vec3A::new(0.0, half, 0.0);
    for i in 0..segs {
        let a0 = i as f32 * TAU / segs as f32;
        let a1 = (i + 1) as f32 * TAU / segs as f32;
        let p0 = Vec3A::new(top_radius * a0.cos(), half, top_radius * a0.sin());
        let p1 = Vec3A::new(top_radius * a1.cos(), half, top_radius * a1.sin());

        let base = (segs * 7 + i * 3) as u32;
        positions.extend_from_slice(&[center_top, p0, p1]);
        for _ in 0..3 {
            normals.push(top_normal);
        }

        uvs.push(Vec2::new(0.5, 0.5));
        uvs.push(Vec2::new(0.5 + 0.5 * a0.cos(), 0.5 + 0.5 * a0.sin()));
        uvs.push(Vec2::new(0.5 + 0.5 * a1.cos(), 0.5 + 0.5 * a1.sin()));

        loops.extend_from_slice(&[base, base + 1, base + 2]);
        face_counts.push(3u32);
    }

    (positions, normals, uvs, loops, face_counts)
}

fn read_f32(tape: &Tape, op_idx: usize, local: usize, default: f32) -> f32 {
    let input_base = tape.input_base[op_idx] as usize;
    tape.inputs
        .get(input_base + local)
        .copied()
        .map(f32::from_bits)
        .unwrap_or(default)
}

fn read_u32(tape: &Tape, op_idx: usize, local: usize, default: u32) -> u32 {
    let input_base = tape.input_base[op_idx] as usize;
    tape.inputs
        .get(input_base + local)
        .copied()
        .unwrap_or(default)
}
