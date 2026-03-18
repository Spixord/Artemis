pub mod geometry;
mod ids;
pub mod modeling;

pub use modeling::prelude::{OpCtx, Selection};

pub use modeling::preview::PreviewResult;

use crate::core::registry::CoreRegistryBuilder;
// use modeling::extrude::ExtrudeOp;
// pub use modeling::registry::dispatch;
pub use modeling::registry::dispatch_preview;

/// Initialize built-in operators.
// pub fn register_builtin_ops() {
//     register_op(Box::new(ExtrudeOp));
// }

pub fn register_geometry_config(builder: &mut CoreRegistryBuilder) {
    geometry::register_geometry_domain(builder);
    geometry::register_geometry_categories(builder);
    geometry::register_geometry_nodes(builder);
}

pub fn register_modeling_config(builder: &mut CoreRegistryBuilder) {
    modeling::register_modeling_domain(builder);
    modeling::register_modeling_categories(builder);
    modeling::register_modeling_nodes(builder);
}
