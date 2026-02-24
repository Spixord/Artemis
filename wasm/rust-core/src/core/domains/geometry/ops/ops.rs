use crate::core::mesh::Mesh;
use crate::core::nodes::types::{ExecutionContext, OpCode, ResourceStack, Tape};
use bytemuck::{Pod, Zeroable};

#[repr(C)]
#[derive(Clone, Copy, Pod, Zeroable)]
pub struct CubeParams {
    pub size: f32,
}

pub fn generate_cube_handler(
    op_idx: usize,
    tape: &Tape,
    resource_stack: &mut ResourceStack,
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

    let mesh_handle = resource_stack.get_or_create_mesh(out_reg, &mut ctx.meshes);

    if let Some(gpu_ctx) = ctx.gpu.as_mut() {
        let params = CubeParams { size };
        gpu_ctx.dispatch_geometry(
            OpCode::GenerateCube,
            bytemuck::bytes_of(&params),
            mesh_handle,
        );
    }

    if let Some(mesh) = ctx.meshes.get_mut(mesh_handle) {
        ensure_cube_topology(mesh);
    }
}

fn ensure_cube_topology(mesh: &mut Mesh) {
    const VERTEX_COUNT: usize = 24;
    const FACE_COUNT: usize = 6;
    const TRIANGLE_COUNT: usize = 12;

    mesh.positions_mut().resize(VERTEX_COUNT * 3, 0.0);
    mesh.normals_mut().resize(VERTEX_COUNT * 3, 0.0);
    mesh.uvs_mut().resize(VERTEX_COUNT * 2, 0.0);

    mesh.face_counts_mut().clear();
    mesh.loops_mut().clear();

    for face_idx in 0..FACE_COUNT {
        let base_vertex = face_idx * 4;

        // For each quad face
        mesh.face_counts_mut().push(4);
        mesh.loops_mut().extend_from_slice(&[
            base_vertex as u32,
            (base_vertex + 1) as u32,
            (base_vertex + 2) as u32,
            (base_vertex + 3) as u32,
        ]);
    }

    // Will be filled by rebuild_triangles_from_loops
    mesh.triangles_mut().resize(TRIANGLE_COUNT * 3, 0);

    mesh.mark_dirty();
}
