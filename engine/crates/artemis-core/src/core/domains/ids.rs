use artemis_plugin_api::{CategoryId, DomainId, NodeId};

pub const DOMAIN_GEOMETRY: DomainId = DomainId(1);
pub const DOMAIN_MODELING: DomainId = DomainId(2);

pub const CATEGORY_GEOMETRY_PRIMITIVE: CategoryId = CategoryId(1001);
pub const CATEGORY_GEOMETRY_TRANSFORM: CategoryId = CategoryId(1002);
pub const CATEGORY_MODELING_SELECTION: CategoryId = CategoryId(2001);
pub const CATEGORY_MODELING_INPUT: CategoryId = CategoryId(2002);
pub const CATEGORY_MODELING_EDIT: CategoryId = CategoryId(2003);
pub const CATEGORY_GEOMETRY_IMAGE: CategoryId = CategoryId(2004);

pub const NODE_GEOMETRY_PRIMITIVE_CUBE: NodeId = NodeId(100001);
pub const NODE_GEOMETRY_PRIMITIVE_PLANE: NodeId = NodeId(100002);
pub const NODE_GEOMETRY_PRIMITIVE_SPHERE: NodeId = NodeId(100003);
pub const NODE_GEOMETRY_PRIMITIVE_CYLINDER: NodeId = NodeId(100004);
pub const NODE_GEOMETRY_PRIMITIVE_CONE: NodeId = NodeId(100005);
pub const NODE_GEOMETRY_PRIMITIVE_TORUS: NodeId = NodeId(100006);
pub const NODE_GEOMETRY_TRANSFORM_TRANSFORM: NodeId = NodeId(100007);
pub const NODE_GEOMETRY_IMAGE_REFERENCE: NodeId = NodeId(100008);

pub const NODE_MODELING_SOURCE_PROXY: NodeId = NodeId(200001);
pub const NODE_MODELING_SELECTION_SELECTION_GROUP: NodeId = NodeId(200002);
pub const NODE_MODELING_EDIT_EXTRUDE: NodeId = NodeId(200003);
pub const NODE_MODELING_EDIT_INSET: NodeId = NodeId(200004);

pub const NODE_MODELING_EDIT_BEVEL: NodeId = NodeId(200005);
