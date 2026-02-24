use crate::core::domains::geometry::register_geometry_ops;
use crate::core::domains::{OpCtx, PreviewResult, Selection, register_geometry_config};
use crate::core::mesh::Mesh;
use crate::core::nodes::executor::handler::OpRegistry;
use crate::core::nodes::gpu::shader::ShaderDefinition;
use crate::core::nodes::types::{
    CategoryDef, CategoryId, DomainDef, DomainId, NodeDef, NodeId, OpCode,
};
use once_cell::sync::Lazy;
use std::collections::HashMap;
use std::sync::Mutex;

pub type Handle = u32;

static REGISTRY: Lazy<Mutex<HashMap<Handle, Mesh>>> = Lazy::new(|| Mutex::new(HashMap::new()));

pub struct CoreRegistry {
    // Hierarchy maps
    pub domains: Vec<DomainDef>,
    pub categories: Vec<CategoryDef>,
    pub nodes: Vec<NodeDef>,

    domain_index: HashMap<DomainId, usize>,
    category_index: HashMap<CategoryId, usize>,
    node_index: HashMap<NodeId, usize>,

    pub lowering_input_base: Vec<u32>,
    pub lowering_input_count: Vec<u32>,
    pub lowering_inputs: Vec<u32>,

    pub lowering_output_base: Vec<u32>,
    pub lowering_output_count: Vec<u32>,
    pub lowering_outputs: Vec<u32>,

    pub node_lowering_offsets: Vec<u32>,
    pub node_lowering_counts: Vec<u32>,
    pub lowering_ops: Vec<OpCode>,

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
            domain_index,
            category_index,
            node_index,
            lowering_input_base,
            lowering_input_count,
            lowering_inputs,
            lowering_output_base,
            lowering_output_count,
            lowering_outputs,
            node_lowering_offsets,
            node_lowering_counts,
            lowering_ops,
            shaders: b.shaders,
            domain_labels: b.domain_labels,
            category_labels: b.category_labels,
            node_labels: b.node_labels,
        }
    }

    /// Query helpers
    pub fn get_domain(&self, id: DomainId) -> Option<&DomainDef> {
        self.domain_index
            .get(&id)
            .and_then(|&i| self.domains.get(i))
    }
    pub fn get_category(&self, id: CategoryId) -> Option<&CategoryDef> {
        self.category_index
            .get(&id)
            .and_then(|&i| self.categories.get(i))
    }
    pub fn get_node(&self, id: NodeId) -> Option<&NodeDef> {
        self.node_index.get(&id).and_then(|&i| self.nodes.get(i))
    }

    /// Return the slice of OpCode for a node's lowering
    pub fn get_node_opcodes(&self, id: NodeId) -> Option<&[OpCode]> {
        self.node_index.get(&id).map(|&idx| {
            let offset = self.node_lowering_offsets[idx] as usize;
            let count = self.node_lowering_counts[idx] as usize;
            &self.lowering_ops[offset..offset + count]
        })
    }

    /// Return lowering OpTemplate inputs/outputs ranges for a given node and lowering index
    pub fn get_lowering_io_for_node(
        &self,
        id: NodeId,
        lowering_idx: usize,
    ) -> Option<(&[u32], &[u32])> {
        let node_idx = *self.node_index.get(&id)?;
        let node_offset = self.node_lowering_offsets[node_idx] as usize;
        let count = self.node_lowering_counts[node_idx] as usize;
        if lowering_idx >= count {
            return None;
        }
        let global_idx = node_offset + lowering_idx;
        let in_base = self.lowering_input_base[global_idx] as usize;
        let in_count = self.lowering_input_count[global_idx] as usize;
        let out_base = self.lowering_output_base[global_idx] as usize;
        let out_count = self.lowering_output_count[global_idx] as usize;

        Some((
            &self.lowering_inputs[in_base..in_base + in_count],
            &self.lowering_outputs[out_base..out_base + out_count],
        ))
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
    // register other domains here

    builder.build()
});

pub static OP_REGISTRY: Lazy<OpRegistry> = Lazy::new(|| {
    let mut reg = OpRegistry::new(256);

    register_geometry_ops(&mut reg);
    // other domains register ops here

    reg
});

pub fn free_mesh(handle: Handle) {
    REGISTRY.lock().unwrap().remove(&handle);
}

pub fn with_mesh<T, F>(handle: Handle, f: F) -> Option<T>
where
    F: FnOnce(&Mesh) -> T,
{
    REGISTRY.lock().unwrap().get(&handle).map(f)
}

pub fn with_mesh_mut<T, F>(handle: Handle, f: F) -> Option<T>
where
    F: FnOnce(&mut Mesh) -> T,
{
    REGISTRY.lock().unwrap().get_mut(&handle).map(f)
}

pub fn mesh_topology_version(handle: Handle) -> Option<u32> {
    with_mesh(handle, |m| m.topology_version())
}

pub fn export_topology_if_dirty(handle: Handle) -> Option<u32> {
    with_mesh_mut(handle, |m| {
        m.ensure_topology();
        m.topology_version()
    })
}

// Topology cache accessors
pub fn topology_edge_pairs_ptr(handle: Handle) -> Option<*const u32> {
    with_mesh_mut(handle, |m| {
        m.ensure_topology_and_caches();
        if m.edge_pairs().is_empty() {
            None
        } else {
            Some(m.edge_pairs().as_ptr())
        }
    })
    .flatten()
}

pub fn topology_edge_pairs_len(handle: Handle) -> Option<usize> {
    with_mesh(handle, |m| m.edge_pairs().len())
}

pub fn topology_edge_faces_ptr(handle: Handle) -> Option<*const i32> {
    with_mesh_mut(handle, |m| {
        m.ensure_topology_and_caches();
        if m.edge_faces().is_empty() {
            None
        } else {
            Some(m.edge_faces().as_ptr())
        }
    })
    .flatten()
}

pub fn topology_edge_faces_len(handle: Handle) -> Option<usize> {
    with_mesh(handle, |m| m.edge_faces().len())
}

pub fn topology_triangle_face_ids_ptr(handle: Handle) -> Option<*const u32> {
    with_mesh_mut(handle, |m| {
        m.ensure_topology_and_caches();
        if m.triangle_face_id().is_empty() {
            None
        } else {
            Some(m.triangle_face_id().as_ptr())
        }
    })
    .flatten()
}

pub fn topology_triangle_face_ids_len(handle: Handle) -> Option<usize> {
    with_mesh(handle, |m| m.triangle_face_id().len())
}

pub fn topology_face_ids_ptr(handle: Handle) -> Option<*const u32> {
    with_mesh_mut(handle, |m| {
        m.ensure_topology_and_caches();
        if m.face_ids().is_empty() {
            None
        } else {
            Some(m.face_ids().as_ptr())
        }
    })
    .flatten()
}

pub fn topology_face_ids_len(handle: Handle) -> Option<usize> {
    with_mesh(handle, |m| m.face_ids().len())
}

// Generic topology pointer accessors
macro_rules! topology_cache_ptr {
    ($name:ident, $getter:expr, $type:ty) => {
        pub fn $name(handle: Handle) -> Option<*const $type> {
            with_mesh_mut(handle, |m| m.topology_ptr($getter)).flatten()
        }
    };
}

macro_rules! topology_cache_len {
    ($name:ident, $getter:expr) => {
        pub fn $name(handle: Handle) -> Option<usize> {
            with_mesh_mut(handle, |m| {
                let len = m.topology_len($getter);
                if len > 0 { Some(len) } else { None }
            })
            .flatten()
        }
    };
}

topology_cache_ptr!(
    topology_vertex_face_offsets_ptr,
    |t| t.vertex_face_offsets.as_ref(),
    u32
);
topology_cache_len!(topology_vertex_face_offsets_len, |t| t
    .vertex_face_offsets
    .as_ref());

topology_cache_ptr!(topology_vertex_faces_ptr, |t| t.vertex_faces.as_ref(), u32);
topology_cache_len!(topology_vertex_faces_len, |t| t.vertex_faces.as_ref());

topology_cache_ptr!(topology_face_centers_ptr, |t| t.face_centers.as_ref(), f32);
topology_cache_len!(topology_face_centers_len, |t| t.face_centers.as_ref());

topology_cache_ptr!(topology_face_normals_ptr, |t| t.face_normals.as_ref(), f32);
topology_cache_len!(topology_face_normals_len, |t| t.face_normals.as_ref());

topology_cache_ptr!(topology_face_to_edge_ptr, |t| t.face_to_edge.as_ref(), u32);
topology_cache_len!(topology_face_to_edge_len, |t| t.face_to_edge.as_ref());

/// Run an operator in preview mode on an owned mesh handle.
/// Returns preview result without committing changes.
pub fn run_op_preview_on_handle(
    handle: Handle,
    op_name: &str,
    selection: Selection,
    params_json: &str,
    seq: u32,
) -> Result<PreviewResult, String> {
    // Get the mesh, clone it, and release the lock immediately
    let (mesh_clone, version) = {
        let registry = REGISTRY.lock().unwrap();
        let mesh = registry
            .get(&handle)
            .ok_or_else(|| format!("mesh handle {} not found", handle))?;
        (mesh.clone(), mesh.topology_version())
    };
    // Lock released here

    // Now work on the cloned mesh without holding any registry locks
    let mut cloned_mesh = mesh_clone;
    let mut ctx = OpCtx {
        mesh: &mut cloned_mesh,
        mesh_version: version,
    };

    // Call dispatch_preview - this can now safely acquire registry lock
    crate::core::domains::dispatch_preview(op_name, &mut ctx, &selection, params_json, seq)
}

/// Run an operator on an owned mesh handle.
/// This constructs an OpCtx and dispatches to core::ops::dispatch which will
/// execute the op, apply its returned snapshot and return a JSON result string.
pub fn run_op_on_handle(
    handle: Handle,
    op_name: &str,
    selection: Selection,
    params_json: &str,
) -> Result<String, String> {
    with_mesh_mut(handle, |m| {
        let version = m.topology_version();

        let mut ctx = OpCtx {
            mesh: m,
            mesh_version: version,
        };

        crate::core::domains::dispatch(op_name, &mut ctx, &selection, params_json)
    })
    .ok_or_else(|| format!("mesh handle {} not found", handle))?
}
