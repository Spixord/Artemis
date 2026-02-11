use crate::core::domains::geometry;
use crate::core::nodes::executor::handler::OpRegistry;
use crate::core::nodes::registry::NodeRegistry;
use crate::core::nodes::types::{CategoryDef, CategoryId, DomainDef, DomainId};
use once_cell::sync::Lazy;
use std::collections::HashMap;
use std::sync::Mutex;

pub static GLOBAL_OP_REGISTRY: Lazy<Mutex<OpRegistry>> = Lazy::new(|| {
    let mut reg = OpRegistry::new(256);
    geometry::register_geometry_ops(&mut reg);
    Mutex::new(reg)
});

pub static GLOBAL_NODE_REGISTRY: Lazy<Mutex<NodeRegistry>> = Lazy::new(|| {
    let mut reg = NodeRegistry::new();
    geometry::register_geometry_nodes(&mut reg);
    Mutex::new(reg)
});

pub static GLOBAL_DOMAIN_REGISTRY: Lazy<Mutex<HashMap<DomainId, DomainDef>>> =
    Lazy::new(|| Mutex::new(HashMap::new()));

pub static GLOBAL_CATEGORY_REGISTRY: Lazy<Mutex<HashMap<CategoryId, CategoryDef>>> =
    Lazy::new(|| Mutex::new(HashMap::new()));

pub fn register_domain(def: DomainDef) {
    let mut g = GLOBAL_DOMAIN_REGISTRY
        .lock()
        .expect("domain registry poisoned");
    if g.contains_key(&def.id) {
        panic!("domain id already registered: {}", def.id.0);
    }
    g.insert(def.id, def);
}

pub fn register_category(def: CategoryDef) {
    let mut g = GLOBAL_CATEGORY_REGISTRY
        .lock()
        .expect("category registry poisoned");
    if g.contains_key(&def.id) {
        panic!("category id already registered: {}", def.id.0);
    }
    g.insert(def.id, def);
}

pub fn get_domain(id: DomainId) -> Option<DomainDef> {
    GLOBAL_DOMAIN_REGISTRY.lock().unwrap().get(&id).cloned()
}

pub fn get_category(id: CategoryId) -> Option<CategoryDef> {
    GLOBAL_CATEGORY_REGISTRY.lock().unwrap().get(&id).cloned()
}
