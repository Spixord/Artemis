use crate::core::domains::geometry::register_geometry_ops;
use crate::core::domains::modeling::register_modeling_ops;
use crate::core::domains::{register_geometry_config, register_modeling_config};
use crate::core::nodes::render::shader::ShaderDefinition;
use crate::core::nodes::types::{CategoryDef, DomainDef, NodeDef, OpCode};
use crate::core::runtime::executor::handler::OpRegistry;
use crate::core::schema::{
    DomainSchema, core_category_schema, core_domain_schema, core_node_schema,
};
use artemis_plugin_api::{CategoryId, DomainId, NodeId};
use once_cell::sync::Lazy;
use std::collections::HashMap;

pub struct CoreRegistry {
    // Hierarchy maps
    pub domains: Vec<DomainDef>,
    pub categories: Vec<CategoryDef>,
    pub nodes: Vec<NodeDef>,

    node_index: HashMap<NodeId, usize>,

    pub shaders: Vec<ShaderDefinition>,

    // Label to ID lookups
    pub(crate) domain_labels: HashMap<&'static str, DomainId>,
    pub(crate) category_labels: HashMap<&'static str, CategoryId>,
    pub(crate) node_labels: HashMap<&'static str, NodeId>,
}

impl CoreRegistry {
    pub fn from_builder(b: CoreRegistryBuilder) -> Self {
        // Build index maps
        let mut domain_index = HashMap::with_capacity(b.domains.len());
        for (i, d) in b.domains.iter().enumerate() {
            domain_index.insert(d.id, i);
        }
        let mut category_index = HashMap::with_capacity(b.categories.len());
        for (i, c) in b.categories.iter().enumerate() {
            category_index.insert(c.id, i);
        }
        let mut node_index = HashMap::with_capacity(b.nodes.len());
        for (i, n) in b.nodes.iter().enumerate() {
            node_index.insert(n.id, i);
        }

        let mut lowering_input_base = Vec::new();
        let mut lowering_input_count = Vec::new();
        let mut lowering_inputs = Vec::new();

        let mut lowering_output_base = Vec::new();
        let mut lowering_output_count = Vec::new();
        let mut lowering_outputs = Vec::new();

        let mut node_lowering_offsets = Vec::new();
        let mut node_lowering_counts = Vec::new();
        let mut lowering_ops = Vec::new();

        for node in &b.nodes {
            let node_offset = lowering_ops.len() as u32;
            let node_count = node.lowering.len() as u32;

            for t in node.lowering.iter() {
                // inputs
                lowering_input_base.push(lowering_inputs.len() as u32);
                lowering_input_count.push(t.inputs.len() as u32);
                lowering_inputs.extend_from_slice(t.inputs);

                // outputs
                lowering_output_base.push(lowering_outputs.len() as u32);
                lowering_output_count.push(t.outputs.len() as u32);
                lowering_outputs.extend_from_slice(t.outputs);

                // opcode
                lowering_ops.push(t.op);
            }

            node_lowering_offsets.push(node_offset);
            node_lowering_counts.push(node_count);
        }

        CoreRegistry {
            domains: b.domains,
            categories: b.categories,
            nodes: b.nodes,
            node_index,
            shaders: b.shaders,
            domain_labels: b.domain_labels,
            category_labels: b.category_labels,
            node_labels: b.node_labels,
        }
    }

    pub fn to_schema(&self) -> Vec<DomainSchema> {
        let mut category_nodes: HashMap<CategoryId, Vec<&NodeDef>> = HashMap::new();
        for node in &self.nodes {
            category_nodes
                .entry(node.metadata.category)
                .or_default()
                .push(node);
        }

        let mut domain_categories: HashMap<DomainId, Vec<&CategoryDef>> = HashMap::new();
        for category in &self.categories {
            domain_categories
                .entry(category.domain)
                .or_default()
                .push(category);
        }

        let mut domains = Vec::with_capacity(self.domains.len());

        for domain in &self.domains {
            let mut categories = domain_categories
                .get(&domain.id)
                .cloned()
                .unwrap_or_default();

            categories.sort_by_key(|c| c.id.0);

            let mut category_schemas = Vec::with_capacity(categories.len());

            for category in categories {
                let mut nodes = category_nodes
                    .get(&category.id)
                    .cloned()
                    .unwrap_or_default();

                nodes.sort_by_key(|n| n.id.0);

                let node_schemas = nodes.into_iter().map(core_node_schema).collect();

                category_schemas.push(core_category_schema(category, node_schemas));
            }

            domains.push(core_domain_schema(domain, category_schemas));
        }

        domains.sort_by_key(|d| d.domain.id.0);
        domains
    }

    /// Query helpers
    pub fn get_node(&self, id: NodeId) -> Option<&NodeDef> {
        self.node_index.get(&id).and_then(|&i| self.nodes.get(i))
    }

    /// Shader lookup
    pub fn get_shader(&self, opcode: OpCode) -> Option<&ShaderDefinition> {
        self.shaders.iter().find(|s| s.opcode == opcode)
    }
}

pub struct CoreRegistryBuilder {
    pub domains: Vec<DomainDef>,
    pub categories: Vec<CategoryDef>,
    pub nodes: Vec<NodeDef>,

    pub shaders: Vec<ShaderDefinition>,

    pub domain_labels: HashMap<&'static str, DomainId>,
    pub category_labels: HashMap<&'static str, CategoryId>,
    pub node_labels: HashMap<&'static str, NodeId>,
}

impl CoreRegistryBuilder {
    pub fn new() -> Self {
        Self {
            domains: Vec::new(),
            categories: Vec::new(),
            nodes: Vec::new(),
            shaders: Vec::new(),
            domain_labels: HashMap::new(),
            category_labels: HashMap::new(),
            node_labels: HashMap::new(),
        }
    }

    pub fn register_domain(&mut self, def: DomainDef) {
        if self.domain_labels.contains_key(def.name) {
            panic!("domain label already registered: {}", def.name);
        }
        if self.domains.iter().any(|d| d.id == def.id) {
            panic!("domain id already registered: {:?}", def.id);
        }
        self.domain_labels.insert(def.name, def.id);
        self.domains.push(def);
    }

    pub fn register_category(&mut self, def: CategoryDef) {
        if self.category_labels.contains_key(def.name) {
            panic!("category label already registered: {}", def.name);
        }
        if self.categories.iter().any(|c| c.id == def.id) {
            panic!("category id already registered: {:?}", def.id);
        }
        self.category_labels.insert(def.name, def.id);
        self.categories.push(def);
    }

    pub fn register_node(&mut self, def: NodeDef) {
        if self.node_labels.contains_key(def.metadata.label) {
            panic!("node label already registered: {}", def.metadata.label);
        }
        if self.nodes.iter().any(|n| n.id == def.id) {
            panic!("node id already registered: {:?}", def.id);
        }
        self.node_labels.insert(def.metadata.label, def.id);
        self.nodes.push(def);
    }

    pub fn register_shader(&mut self, def: ShaderDefinition) {
        if self.shaders.iter().any(|s| s.opcode == def.opcode) {
            panic!("shader already registered for opcode {:?}", def.opcode);
        }
        self.shaders.push(def);
    }

    pub fn build(self) -> CoreRegistry {
        CoreRegistry::from_builder(self)
    }
}

pub static CORE_REGISTRY: Lazy<CoreRegistry> = Lazy::new(|| {
    let mut builder = CoreRegistryBuilder::new();

    register_geometry_config(&mut builder);
    register_modeling_config(&mut builder);
    // register other domains here

    builder.build()
});

pub static OP_REGISTRY: Lazy<OpRegistry> = Lazy::new(|| {
    let mut reg = OpRegistry::new(256);

    register_geometry_ops(&mut reg);
    register_modeling_ops(&mut reg);
    // other domains register ops here

    reg
});
