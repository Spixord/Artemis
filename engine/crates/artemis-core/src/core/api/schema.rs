use crate::core::registry::CORE_REGISTRY;
use crate::core::schema::RegistrySchema;
use crate::state::PLUGIN_REGISTRY;

pub fn get_registry_schema() -> String {
    let mut domains = CORE_REGISTRY.to_schema();

    PLUGIN_REGISTRY.with(|r| {
        if let Some(reg) = r.borrow().as_ref() {
            reg.inject_into_schema(&mut domains);
        }
    });

    domains.sort_by_key(|d| d.domain.id.0);

    let schema = RegistrySchema { domains };

    serde_json::to_string(&schema).unwrap_or_else(|e| format!(r#"{{"error":"{}"}}"#, e))
}

pub fn get_node_by_label(label: &str) -> String {
    let reg = &*CORE_REGISTRY;

    if let Some(&node_id) = reg.node_labels.get(label) {
        if let Some(node) = reg.get_node(node_id) {
            return serde_json::to_string(node)
                .unwrap_or_else(|e| format!(r#"{{"error": "{}"}}"#, e));
        }
    }

    format!(r#"{{"error": "Node '{}' not found"}}"#, label)
}

pub fn get_shader_source(opcode: u32) -> String {
    use crate::core::nodes::types::OpCode;

    let reg = &*CORE_REGISTRY;

    if let Ok(op) = OpCode::try_from(opcode) {
        if let Some(shader) = reg.get_shader(op) {
            return shader.source.to_string();
        }
    }

    String::new()
}

pub fn list_domain_names() -> String {
    let reg = &*CORE_REGISTRY;
    let names: Vec<&str> = reg.domains.iter().map(|d| d.name).collect();
    serde_json::to_string(&names).unwrap_or_else(|_| "[]".to_string())
}

pub fn list_category_names(domain_name: &str) -> String {
    let reg = &*CORE_REGISTRY;

    if let Some(&domain_id) = reg.domain_labels.get(domain_name) {
        let names: Vec<&str> = reg
            .categories
            .iter()
            .filter(|c| c.domain == domain_id)
            .map(|c| c.name)
            .collect();

        return serde_json::to_string(&names).unwrap_or_else(|_| "[]".to_string());
    }

    "[]".to_string()
}

pub fn list_node_names(category_name: &str) -> String {
    let reg = &*CORE_REGISTRY;

    if let Some(&category_id) = reg.category_labels.get(category_name) {
        let names: Vec<&str> = reg
            .nodes
            .iter()
            .filter(|n| n.metadata.category == category_id)
            .map(|n| n.metadata.label)
            .collect();

        return serde_json::to_string(&names).unwrap_or_else(|_| "[]".to_string());
    }

    "[]".to_string()
}
