mod core;

use crate::core::mesh::Mesh;
use crate::core::{primitives};

fn main() {
    let cube = primitives::make_cube(1.0);

    let mut mesh = cube.clone();
    let topology = mesh.ensure_topology();
    println!("Edge count: {}", topology.edge_count);
}
