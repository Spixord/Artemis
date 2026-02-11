use crate::core::nodes::types::{CategoryId, NodeDef, NodeId, NodeSignature, OpCode};
use hashbrown::HashMap;

pub struct NodeRegistry {
    pub node_ids: Vec<NodeId>,
    pub node_labels: Vec<&'static str>,
    pub node_categories: Vec<CategoryId>,
    pub node_signatures: Vec<NodeSignature>,

    pub lowering_input_base: Vec<u32>,
    pub lowering_input_count: Vec<u32>,
    pub lowering_inputs: Vec<u32>,

    pub lowering_output_base: Vec<u32>,
    pub lowering_output_count: Vec<u32>,
    pub lowering_outputs: Vec<u32>,

    pub node_lowering_offsets: Vec<u32>,
    pub node_lowering_counts: Vec<u32>,
    pub lowering_ops: Vec<OpCode>,

    pub label_to_node: HashMap<&'static str, NodeId>,
}

impl NodeRegistry {
    pub fn new() -> Self {
        Self {
            node_ids: Vec::new(),
            node_labels: Vec::new(),
            node_categories: Vec::new(),
            node_signatures: Vec::new(),

            lowering_input_base: Vec::new(),
            lowering_input_count: Vec::new(),
            lowering_inputs: Vec::new(),

            lowering_output_base: Vec::new(),
            lowering_output_count: Vec::new(),
            lowering_outputs: Vec::new(),

            node_lowering_offsets: Vec::new(),
            node_lowering_counts: Vec::new(),
            lowering_ops: Vec::new(),

            label_to_node: HashMap::new(),
        }
    }

    pub fn register_node(&mut self, def: NodeDef) {
        if self.label_to_node.contains_key(def.metadata.label) {
            panic!("label already defined");
        }

        self.node_ids.push(def.id);
        self.node_labels.push(def.metadata.label);
        self.node_categories.push(def.metadata.category);
        self.node_signatures.push(def.signature);

        let offsets = self.lowering_ops.len() as u32;
        let counts = def.lowering.len() as u32;

        for t in def.lowering.iter() {
            self.lowering_input_base
                .push(self.lowering_inputs.len() as u32);
            self.lowering_input_count.push(t.inputs.len() as u32);
            self.lowering_inputs.extend_from_slice(t.inputs);

            self.lowering_output_base
                .push(self.lowering_outputs.len() as u32);
            self.lowering_output_count.push(t.outputs.len() as u32);
            self.lowering_outputs.extend_from_slice(t.outputs);

            self.lowering_ops.push(t.op);
        }

        self.node_lowering_offsets.push(offsets);
        self.node_lowering_counts.push(counts);

        self.label_to_node.insert(def.metadata.label, def.id);
    }
}
