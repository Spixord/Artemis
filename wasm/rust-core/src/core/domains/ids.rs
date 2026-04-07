use crate::core::nodes::types::{CategoryId, DomainId, NodeId};

pub const DOMAIN_GEOMETRY: DomainId = DomainId(0);
pub const DOMAIN_MODELING: DomainId = DomainId(1);

pub const CATEGORY_PRIMITIVE: CategoryId = CategoryId(0);
pub const CATEGORY_SELECTION: CategoryId = CategoryId(1);
pub const CATEGORY_INPUT: CategoryId = CategoryId(2);
pub const CATEGORY_OUTPUT: CategoryId = CategoryId(3);

pub const NODE_CUBE: NodeId = NodeId(0);
pub const NODE_PLANE: NodeId = NodeId(1);
pub const NODE_SPHERE: NodeId = NodeId(2);
pub const NODE_CYLINDER: NodeId = NodeId(3);
pub const NODE_CONE: NodeId = NodeId(4);
pub const NODE_TORUS: NodeId = NodeId(5);

pub const NODE_SELECTION_GROUP: NodeId = NodeId(10);
pub const NODE_MESH_INPUT: NodeId = NodeId(11);
pub const NODE_MESH_OUTPUT: NodeId = NodeId(12);
