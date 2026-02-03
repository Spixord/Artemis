use crate::core::mesh::Mesh;
use crate::core::nodes::types::*;
use crate::core::resources::pools::MeshHandle;
use bytemuck::{Pod, Zeroable};

#[repr(C)]
#[derive(Clone, Copy, Pod, Zeroable)]
pub struct CubeParams {
    pub size: f32,
}

pub fn generate_cube_handler(
    op_idx: usize,
    tape: &Tape,
    regs: &mut Registers,
    resource: &mut ResourceStack,
    ctx: &mut ExecutionContext,
) {
    let input_base = tape.input_base[op_idx] as usize;
    let input_reg = tape.inputs[input_base] as usize;
    let size = regs.f32s[input_reg];

    let out_base = tape.output_base[op_idx] as usize;
    let out_reg = tape.outputs[out_base] as usize;

    // Ensure resource stack has space
    if resource.meshes.len() <= out_reg {
        resource.meshes.resize(out_reg + 1, MeshHandle(0));
    }

    let mesh_handle = if resource.meshes[out_reg].0 != 0 {
        resource.meshes[out_reg]
    } else {
        let h = ctx.meshes.insert(Mesh::new());
        resource.meshes[out_reg] = h;
        h
    };

    let mesh = match ctx.meshes.get_mut(mesh_handle) {
        Some(m) => m,
        None => {
            eprintln!("Failed to get mesh handle {}", mesh_handle.0);
            return;
        }
    };

    if let Some(gpu_ctx) = ctx.gpu.as_mut() {
        ensure_cube_topology(mesh);

        let params = CubeParams { size };
        let params_bytes = bytemuck::bytes_of(&params);

        gpu_ctx.dispatch_geometry(OpCode::GenerateCube, params_bytes, mesh_handle, &ctx.meshes);

        gpu_ctx.read_mesh_back(mesh_handle, mesh);

        mesh.mark_clean();
    }

    mesh.ensure_topology_and_caches();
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
