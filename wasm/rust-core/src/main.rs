mod core;

use crate::core::mesh::Mesh;
use crate::core::primitives::make_cube;

fn print_slice_prefix<T: std::fmt::Debug>(name: &str, s: &[T], n: usize) {
    let len = s.len();
    let take = n.min(len);
    print!("{} (len={}) : [", name, len);
    for (i, v) in s.iter().take(take).enumerate() {
        if i > 0 {
            print!(", ");
        }
        print!("{:?}", v);
    }
    if len > take {
        print!(", ...");
    }
    println!("]");
}

fn print_mesh_info(label: &str, mesh: &mut Mesh) {
    println!("\n=== {} ===", label);
    println!("vertex_count: {}", mesh.vertex_count());
    println!("positions.len: {}", mesh.positions.len());
    println!("loops.len: {}", mesh.loops.len());
    println!("face_counts.len: {}", mesh.face_counts.len());
    println!(
        "triangles.len: {} ({} tris)",
        mesh.triangles.len(),
        mesh.triangles.len() / 3
    );
    println!("uvs.len: {}", mesh.uvs.len());
    println!("normals.len: {}", mesh.normals.len());
    println!("topology_version (before): {}", mesh.topology_version);

    // Ensure topology is built and print its summary
    let topo = mesh.ensure_topology();
    println!(
        "topology: vertex_count={}, edge_count={}, face_count={}",
        topo.vertex_count, topo.edge_count, topo.face_count
    );

    print_slice_prefix("edge_pairs (prefix)", &topo.edge_pairs, 8);
    print_slice_prefix("edge_faces (prefix)", &topo.edge_faces, 8);
    print_slice_prefix("face_to_edge (prefix)", &topo.face_to_edge, 12);
    print_slice_prefix(
        "vertex_face_offsets (prefix)",
        &topo.vertex_face_offsets,
        12,
    );
    print_slice_prefix("vertex_faces (prefix)", &topo.vertex_faces, 12);
    print_slice_prefix("triangle_face_id (prefix)", &topo.triangle_face_id, 12);
    print_slice_prefix("face_centers (prefix floats)", &topo.face_centers, 9);
    print_slice_prefix("face_normals (prefix floats)", &topo.face_normals, 9);
    print_slice_prefix("face_ids (prefix)", &topo.face_ids, 12);
}

fn main() {
    // Cube
    let mut cube = make_cube(2.0);
    print_mesh_info("Cube", &mut cube);

    // UV Sphere
    // let mut sphere = make_uv_sphere(1.0, 16, 12);
    // print_mesh_info("UV Sphere", &mut sphere);
}
