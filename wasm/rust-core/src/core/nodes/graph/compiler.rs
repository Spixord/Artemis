use crate::core::nodes::types::*;
use crate::core::nodes::graph::types::{Compiler, Graph};
use crate::core::nodes::registry::NodeRegistry;

impl Compiler {
    pub fn compile(graph: &Graph, registry: &NodeRegistry) -> Tape {
        let mut tape = Tape {
            opcodes: Vec::new(),
            input_base: Vec::new(),
            output_base: Vec::new(),
            inputs: Vec::new(),
            outputs: Vec::new(),
            segments: Vec::new(), // Populated at the end
        };

        let sorted_nodes = &graph.nodes;

        // TODO: implement topo sort

        // 2. Lowering & Register Allocation
        let mut current_input_base = 0;
        let mut current_output_base = 0;
        let mut cpu_start = 0;

        for node in sorted_nodes {
            let def = &registry.node_ids[node.def_id.raw() as usize];
            // Look up lowering recipes (simplified)
            // In reality: registry.get_lowering(node.def_id)

            // Example: Lowering a Cube Node
            // OpCode: GenerateCube
            tape.opcodes.push(OpCode::GenerateCube as u32);

            tape.input_base.push(current_input_base);
            tape.output_base.push(current_output_base);

            // Allocate Inputs (Look up connections)
            // tape.inputs.push( physically_allocated_reg );
            current_input_base += 1;

            // Allocate Outputs (New registers)
            // tape.outputs.push( new_reg );
            current_output_base += 1;
        }

        // 3. Segmentation (Batching)
        // Simple pass: grouped by CPU vs GPU compatibility
        tape.segments.push(ExecSegment::Cpu { range: 0..tape.opcodes.len() as u32 });

        tape
    }
}