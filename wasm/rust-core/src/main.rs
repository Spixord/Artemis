mod core {
    pub mod builder;
    pub mod mesh;
    pub mod domains;
    pub mod registry;
    pub mod topology;
}

use core::domains::Selection;
use rust_core::core::domains::geometry::primitives::make_cube;
use core::registry::{insert_mesh, run_op_on_handle, with_mesh};
use serde_json::json;

fn print_mesh_properties(handle: u32, label: &str) {
    println!("\n========== {} ==========", label);

    with_mesh(handle, |mesh| {
        let vcount = mesh.vertex_count();
        let tri_count = mesh.triangles.len() / 3;
        let face_count = mesh.face_counts.len();
        let loop_count = mesh.loops.len();
        let uv_count = mesh.uvs.len() / 2;

        println!("Vertices: {}", vcount);
        println!("Triangles: {}", tri_count);
        println!("Faces: {}", face_count);
        println!("Loops: {}", loop_count);
        println!("UV pairs: {}", uv_count);

        println!("\nPositions:");
        for i in 0..vcount {
            let base = i * 3;
            println!(
                "  v{}: [{:.2}, {:.2}, {:.2}]",
                i,
                mesh.positions[base],
                mesh.positions[base + 1],
                mesh.positions[base + 2]
            );
        }

        println!("\nNormals:");
        for i in 0..vcount {
            let base = i * 3;
            if base + 2 < mesh.normals.len() {
                println!(
                    "  n{}: [{:.2}, {:.2}, {:.2}]",
                    i,
                    mesh.normals[base],
                    mesh.normals[base + 1],
                    mesh.normals[base + 2]
                );
            }
        }

        println!("\nUVs (first 10 loops):");
        for i in 0..loop_count.min(10) {
            let base = i * 2;
            if base + 1 < mesh.uvs.len() {
                println!(
                    "  loop{}: [{:.3}, {:.3}]",
                    i,
                    mesh.uvs[base],
                    mesh.uvs[base + 1]
                );
            }
        }

        println!("\nFace counts: {:?}", mesh.face_counts);
        println!("Loops per face: {:?}", mesh.loops);

        println!("\nTriangle indices (first 6):");
        for i in 0..mesh.triangles.len().min(6) {
            print!("{} ", mesh.triangles[i]);
        }
        println!();
    });
}

fn main() {
    println!("=== Mesh Operations Test ===\n");

    // Initialize and register all operations
    crate::core::domains::register_builtin_ops();

    // Create a cube
    println!("Creating cube with size 2.0...");
    let cube = make_cube(2.0);
    let handle = insert_mesh(cube);

    print_mesh_properties(handle, "CUBE - Initial State");

    // Create selection for first face (face 0)
    let selection = Selection {
        scope: core::domains::Face,
        handles: vec![5],
    };

    // Perform extrude operation
    println!("\n>>> Extruding face 0 with distance=0.5, creating caps...");

    let extrude_params = json!({
        "distance": 2.676354,
        "mode": "VertexNormal",
        "create_caps": true,
        "merge_distance": 0.0
    });

    let selection_json = serde_json::to_string(&selection).unwrap();
    let result = run_op_on_handle(handle, "extrude", selection, &extrude_params.to_string());

    match result {
        Ok(delta_json) => {
            println!("Extrude succeeded!");
            println!("Delta: {}", delta_json);
        }
        Err(e) => {
            println!("Extrude failed: {}", e);
        }
    }

    print_mesh_properties(handle, "CUBE - After Extrude");

    // Examine the created vertices and their properties
    with_mesh(handle, |mesh| {
        println!("\n========== Detailed UV Analysis ==========");
        println!("Total UV pairs: {}", mesh.uvs.len() / 2);

        if mesh.uvs.len() >= 20 {
            println!("\nUV samples across the mesh:");
            let step = mesh.uvs.len() / 10;
            for i in 0..mesh.uvs.len() {
                println!("  uv[{}]: [{:.4}]", i, mesh.uvs[i]);
            }
        }

        println!("\nVertex normal distribution:");
        let vcount = mesh.vertex_count();
        for i in 0..vcount.min(10) {
            let base = i * 3;
            if base + 2 < mesh.normals.len() {
                let len = (mesh.normals[base].powi(2)
                    + mesh.normals[base + 1].powi(2)
                    + mesh.normals[base + 2].powi(2))
                .sqrt();
                println!("  v{} normal magnitude: {:.4}", i, len);
            }
        }
    });
}
