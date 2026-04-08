use crate::core::nodes::gpu::gmesh::Aabb;
use crate::core::nodes::types::OpCode;
use crate::core::runtime::types::{ExecutionContext, Tape, ValueStore};
use crate::request_mesh_buffers;
use bytemuck::{Pod, Zeroable};
use glam::Vec3A;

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

pub fn generate_cube_handler(
    op_idx: usize,
    tape: &Tape,
    values: &mut ValueStore,
    ctx: &mut ExecutionContext,
) {
    let size = if tape.input_base.len() > op_idx {
        let input_index = tape.input_base[op_idx] as usize;
        if input_index < tape.inputs.len() {
            f32::from_bits(tape.inputs[input_index])
        } else {
            2.0
        }
    } else {
        2.0
    };

    let out_reg = tape.outputs[tape.output_base[op_idx] as usize] as usize;

    let mesh_handle = values.get_or_create_mesh(out_reg, &mut ctx.meshes);

    let vertex_count: u32 = 24;
    let index_count: u32 = 36;

    request_mesh_buffers(mesh_handle.0, vertex_count, index_count);

    if let Some(gpu_ctx) = ctx.gpu.as_mut() {
        let params = CubeParams { size };
        gpu_ctx.dispatch_geometry(
            OpCode::GenerateCube,
            bytemuck::bytes_of(&params),
            mesh_handle,
        );

        let half = size * 0.5;
        let extent = Vec3A::splat(half);
        gpu_ctx.set_mesh_aabb(
            mesh_handle,
            Aabb {
                min: -extent,
                max: extent,
            },
        );
    }

    if let Some(mesh) = ctx.meshes.get_mut(mesh_handle) {
        *mesh.face_counts_mut() = vec![4; 6];
        *mesh.loops_mut() = vec![
            0, 1, 2, 3, 4, 5, 6, 7, // Front & Back
            0, 3, 6, 5, 1, 4, 7, 2, // Left & Right
            3, 2, 7, 6, 0, 5, 4, 1, // Top & Bottom
        ];

        mesh.mark_dirty();
    }
}

pub fn generate_plane_handler(
    op_idx: usize,
    tape: &Tape,
    values: &mut ValueStore,
    ctx: &mut ExecutionContext,
) {
    let width = read_f32(tape, op_idx, 0, 2.0);
    let height = read_f32(tape, op_idx, 1, 2.0);
    let x_segments = read_u32(tape, op_idx, 2, 1).max(1);
    let y_segments = read_u32(tape, op_idx, 3, 1).max(1);

    let out_reg = tape.outputs[tape.output_base[op_idx] as usize] as usize;
    let mesh_handle = values.get_or_create_mesh(out_reg, &mut ctx.meshes);

    let num_quads = x_segments * y_segments;
    let vertex_count = num_quads * 4;
    let index_count = num_quads * 6;
    request_mesh_buffers(mesh_handle.0, vertex_count, index_count);

    if let Some(gpu_ctx) = ctx.gpu.as_mut() {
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

    if let Some(mesh) = ctx.meshes.get_mut(mesh_handle) {
        let mut loops = Vec::with_capacity(num_quads as usize * 4);
        let mut face_counts = Vec::with_capacity(num_quads as usize);

        for q in 0..num_quads {
            let base = q * 4;
            loops.extend_from_slice(&[base, base + 1, base + 2, base + 3]);
            face_counts.push(4u32);
        }

        *mesh.face_counts_mut() = face_counts;
        *mesh.loops_mut() = loops;
        mesh.mark_dirty();
    }
}

pub fn generate_sphere_handler(
    op_idx: usize,
    tape: &Tape,
    values: &mut ValueStore,
    ctx: &mut ExecutionContext,
) {
    let radius = read_f32(tape, op_idx, 0, 1.0);
    let u_segments = read_u32(tape, op_idx, 1, 24).max(3);
    let v_segments = read_u32(tape, op_idx, 2, 16).max(2);

    let out_reg = tape.outputs[tape.output_base[op_idx] as usize] as usize;
    let mesh_handle = values.get_or_create_mesh(out_reg, &mut ctx.meshes);

    let num_quads = u_segments * v_segments;
    let vertex_count = num_quads * 4;
    let index_count = num_quads * 6;
    request_mesh_buffers(mesh_handle.0, vertex_count, index_count);

    if let Some(gpu_ctx) = ctx.gpu.as_mut() {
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

    if let Some(mesh) = ctx.meshes.get_mut(mesh_handle) {
        let mut loops = Vec::with_capacity(num_quads as usize * 4);
        let mut face_counts = Vec::with_capacity(num_quads as usize);

        for q in 0..num_quads {
            let base = q * 4;
            loops.extend_from_slice(&[base, base + 1, base + 2, base + 3]);
            face_counts.push(4u32);
        }

        *mesh.face_counts_mut() = face_counts;
        *mesh.loops_mut() = loops;
        mesh.mark_dirty();
    }
}

pub fn generate_cylinder_handler(
    op_idx: usize,
    tape: &Tape,
    values: &mut ValueStore,
    ctx: &mut ExecutionContext,
) {
    let top_radius = read_f32(tape, op_idx, 0, 1.0);
    let bottom_radius = read_f32(tape, op_idx, 1, 1.0);
    let height = read_f32(tape, op_idx, 2, 2.0);
    let segments = read_u32(tape, op_idx, 3, 24).max(3);
    let out_reg = tape.outputs[tape.output_base[op_idx] as usize] as usize;
    let mesh_handle = values.get_or_create_mesh(out_reg, &mut ctx.meshes);

    // Flat-shaded layout: segs*4 side verts + segs*3 bot cap + segs*3 top cap
    let vertex_count = segments * 10;
    let index_count = segments * 12;

    request_mesh_buffers(mesh_handle.0, vertex_count, index_count);

    if let Some(gpu_ctx) = ctx.gpu.as_mut() {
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

    if let Some(mesh) = ctx.meshes.get_mut(mesh_handle) {
        let segs = segments as usize;
        let mut loops = Vec::with_capacity(segs * 4 + segs * 3 + segs * 3);
        let mut face_counts = Vec::with_capacity(segs * 3);

        // Side quads: 4 unique verts each
        for i in 0..segs {
            let base = (i * 4) as u32;
            loops.extend_from_slice(&[base, base + 1, base + 2, base + 3]);
            face_counts.push(4u32);
        }
        // Bottom cap tris
        let bot_base = (segs * 4) as u32;
        for i in 0..segs {
            let base = bot_base + (i * 3) as u32;
            loops.extend_from_slice(&[base, base + 1, base + 2]);
            face_counts.push(3u32);
        }
        // Top cap tris
        let top_base = (segs * 7) as u32;
        for i in 0..segs {
            let base = top_base + (i * 3) as u32;
            loops.extend_from_slice(&[base, base + 1, base + 2]);
            face_counts.push(3u32);
        }

        *mesh.face_counts_mut() = face_counts;
        *mesh.loops_mut() = loops;
        mesh.mark_dirty();
    }
}

pub fn generate_cone_handler(
    op_idx: usize,
    tape: &Tape,
    values: &mut ValueStore,
    ctx: &mut ExecutionContext,
) {
    let radius = read_f32(tape, op_idx, 0, 1.0);
    let height = read_f32(tape, op_idx, 1, 2.0);
    let segments = read_u32(tape, op_idx, 2, 24).max(3);
    let out_reg = tape.outputs[tape.output_base[op_idx] as usize] as usize;
    let mesh_handle = values.get_or_create_mesh(out_reg, &mut ctx.meshes);

    let top_radius = 0.0f32;
    let bottom_radius = radius;

    // Flat-shaded layout mirrors cylinder shader (top_radius = 0):
    // segs*4 side verts + segs*3 bot cap + segs*3 top cap
    let vertex_count = segments * 10;
    let index_count = segments * 12;

    request_mesh_buffers(mesh_handle.0, vertex_count, index_count);

    if let Some(gpu_ctx) = ctx.gpu.as_mut() {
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

    if let Some(mesh) = ctx.meshes.get_mut(mesh_handle) {
        let segs = segments as usize;
        let mut loops = Vec::with_capacity(segs * 4 + segs * 3 + segs * 3);
        let mut face_counts = Vec::with_capacity(segs * 3);

        // Side quads (degenerate at apex when top_radius=0, still valid tris)
        for i in 0..segs {
            let base = (i * 4) as u32;
            loops.extend_from_slice(&[base, base + 1, base + 2, base + 3]);
            face_counts.push(4u32);
        }
        // Bottom cap tris
        let bot_base = (segs * 4) as u32;
        for i in 0..segs {
            let base = bot_base + (i * 3) as u32;
            loops.extend_from_slice(&[base, base + 1, base + 2]);
            face_counts.push(3u32);
        }
        // Top cap tris (degenerate for cone; included so buffer layout matches shader)
        let top_base = (segs * 7) as u32;
        for i in 0..segs {
            let base = top_base + (i * 3) as u32;
            loops.extend_from_slice(&[base, base + 1, base + 2]);
            face_counts.push(3u32);
        }

        *mesh.face_counts_mut() = face_counts;
        *mesh.loops_mut() = loops;
        mesh.mark_dirty();
    }
}

pub fn generate_torus_handler(
    op_idx: usize,
    tape: &Tape,
    values: &mut ValueStore,
    ctx: &mut ExecutionContext,
) {
    let major_radius = read_f32(tape, op_idx, 0, 1.0);
    let minor_radius = read_f32(tape, op_idx, 1, 0.25);
    let radial_segments = read_u32(tape, op_idx, 2, 24).max(3);
    let tubular_segments = read_u32(tape, op_idx, 3, 16).max(3);

    let out_reg = tape.outputs[tape.output_base[op_idx] as usize] as usize;
    let mesh_handle = values.get_or_create_mesh(out_reg, &mut ctx.meshes);

    let num_quads = radial_segments * tubular_segments;
    let vertex_count = num_quads * 4;
    let index_count = num_quads * 6;
    request_mesh_buffers(mesh_handle.0, vertex_count, index_count);

    if let Some(gpu_ctx) = ctx.gpu.as_mut() {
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
        gpu_ctx.set_mesh_aabb(
            mesh_handle,
            Aabb {
                min: Vec3A::splat(-(major_radius + minor_radius)),
                max: Vec3A::splat(major_radius + minor_radius),
            },
        );
    }

    if let Some(mesh) = ctx.meshes.get_mut(mesh_handle) {
        let mut loops = Vec::with_capacity(num_quads as usize * 4);
        let mut face_counts = Vec::with_capacity(num_quads as usize);

        for q in 0..num_quads {
            let base = q * 4;
            loops.extend_from_slice(&[base, base + 1, base + 2, base + 3]);
            face_counts.push(4u32);
        }

        *mesh.face_counts_mut() = face_counts;
        *mesh.loops_mut() = loops;
        mesh.mark_dirty();
    }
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
