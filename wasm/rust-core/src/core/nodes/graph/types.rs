use std::collections::HashMap;
use crate::core::nodes::types::NodeId;

pub struct Graph {
    pub nodes: Vec<NodeInstance>,
    pub connections: Vec<Connection>,
}

pub struct NodeInstance {
    pub id: u32,
    pub def_id: NodeId,
}

pub struct Connection {
    pub from_node: u32,
    pub from_port: u32,
    pub to_node: u32,
    pub to_port: u32,
}

pub struct Compiler {
    vreg_map: HashMap<(u32, u32), u32>, // (NodeInstance, Port) -> VirtualReg
    tape_ops: Vec<u32>,
}