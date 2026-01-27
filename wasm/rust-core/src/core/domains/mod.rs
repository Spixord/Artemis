mod modeling;
pub mod normals;
pub mod triangulation;
pub mod uv;
pub mod geometry;

pub use normals::compute_vertex_normals_snapshot;
pub use uv::{compute_uvs_snapshot, UVProjection};

pub use modeling::prelude::Scope::Face;
pub use modeling::prelude::{OpCtx, Selection};

pub use modeling::preview::PreviewResult;

pub use modeling::registry::dispatch;
pub use modeling::registry::dispatch_preview;
pub use modeling::registry::register_op;

use modeling::extrude::ExtrudeOp;

/// Initialize built-in operators.
pub fn register_builtin_ops() {
    register_op(Box::new(ExtrudeOp));
}
