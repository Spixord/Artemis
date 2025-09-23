pub mod triangulation;
pub mod normals;
mod uv;

pub use triangulation::triangulate_mesh;
pub use normals::{compute_vertex_normals};
pub use uv::{compute_uvs, UVProjection};