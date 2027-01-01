pub mod geometry;
mod ids;
pub mod modeling;
use crate::core::registry::CoreRegistryBuilder;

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
