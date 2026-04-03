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
