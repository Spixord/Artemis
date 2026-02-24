pub mod geometry;
mod ids;
mod modeling;
pub mod normals;
pub mod triangulation;
pub mod uv;

pub use modeling::prelude::{OpCtx, Selection};

pub use modeling::preview::PreviewResult;

use crate::core::registry::CoreRegistryBuilder;
use modeling::extrude::ExtrudeOp;
pub use modeling::registry::dispatch;
pub use modeling::registry::dispatch_preview;
pub use modeling::registry::register_op;

/// Initialize built-in operators.
pub fn register_builtin_ops() {
    register_op(Box::new(ExtrudeOp));
}

pub fn register_geometry_config(builder: &mut CoreRegistryBuilder) {
    geometry::register_geometry_domain(builder);
    geometry::register_geometry_categories(builder);
    geometry::register_geometry_nodes(builder);
}
