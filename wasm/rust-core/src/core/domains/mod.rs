pub mod geometry;
mod ids;
mod modeling;
pub mod normals;
mod registry;
pub mod triangulation;
pub mod uv;

pub use modeling::prelude::{OpCtx, Selection};
use once_cell::sync::Lazy;

pub use modeling::preview::PreviewResult;

pub use modeling::registry::dispatch;
pub use modeling::registry::dispatch_preview;
pub use modeling::registry::register_op;

use crate::core::domains::ids::{CATEGORY_PRIMITIVE, DOMAIN_GEOMETRY};
use crate::core::domains::registry::{
    register_category, register_domain, GLOBAL_NODE_REGISTRY, GLOBAL_OP_REGISTRY,
};
use crate::core::nodes::types::{CategoryDef, DomainDef};
use modeling::extrude::ExtrudeOp;

/// Initialize built-in operators.
pub fn register_builtin_ops() {
    register_domain(DomainDef {
        id: DOMAIN_GEOMETRY,
        name: "Geometry",
        description: "Procedural geometry generation and topology tools",
    });

    register_category(CategoryDef {
        id: CATEGORY_PRIMITIVE,
        domain: DOMAIN_GEOMETRY,
        parents: smallvec::smallvec![],
        name: "Primitives",
        description: "Primitive generators",
    });

    geometry::register_geometry_shaders();

    Lazy::force(&GLOBAL_NODE_REGISTRY);
    Lazy::force(&GLOBAL_OP_REGISTRY);

    register_op(Box::new(ExtrudeOp));
}
