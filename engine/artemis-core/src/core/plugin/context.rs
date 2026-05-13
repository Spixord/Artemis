use artemis_plugin_api::{
    AssetId, AssetStore, ConnectionId, DiagnosticSink, ExportContext, ImportContext, NodeId,
    PortRef, PortValue, ProgressReporter, Result, SceneRead, SceneWrite,
};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CreatedNode {
    pub id: NodeId,
    pub spec_key: String,
    pub position: [f32; 2],
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CreatedAsset {
    pub id: AssetId,
    pub name: String,
    pub mime: String,
    pub bytes: Vec<u8>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct ScenePatch {
    pub created_nodes: Vec<CreatedNode>,
    pub deleted_nodes: Vec<NodeId>,
    pub input_values: Vec<(NodeId, String, PortValue)>,
    pub connections: Vec<(PortRef, PortRef)>,
    pub disconnected: Vec<ConnectionId>,
    pub created_assets: Vec<CreatedAsset>,
    pub diagnostics: Vec<String>,
    pub progress: Vec<(f32, Option<String>)>,
}

pub struct ImportSession<'a> {
    patch: &'a mut ScenePatch,
    next_node_id: u64,
    next_asset_id: u64,
    node_specs: BTreeMap<NodeId, String>,
}

impl<'a> ImportSession<'a> {
    pub fn new(patch: &'a mut ScenePatch) -> Self {
        Self {
            patch,
            next_node_id: 1,
            next_asset_id: 1,
            node_specs: BTreeMap::new(),
        }
    }

    fn alloc_node_id(&mut self) -> NodeId {
        let id = NodeId::new(self.next_node_id);
        self.next_node_id += 1;
        id
    }

    fn alloc_asset_id(&mut self) -> AssetId {
        let id = AssetId::new(self.next_asset_id);
        self.next_asset_id += 1;
        id
    }
}

struct ImportScene<'a> {
    patch: &'a mut ScenePatch,
    next_node_id: &'a mut u64,
    node_specs: &'a mut BTreeMap<NodeId, String>,
}

impl<'a> SceneRead for ImportScene<'a> {
    fn scene_name(&self) -> &str {
        "import-session"
    }

    fn list_nodes(&self) -> Vec<NodeId> {
        self.node_specs.keys().copied().collect()
    }

    fn node_spec_key(&self, node: NodeId) -> Option<&str> {
        self.node_specs.get(&node).map(|s| s.as_str())
    }
}

impl<'a> SceneWrite for ImportScene<'a> {
    fn create_node(&mut self, spec_key: &str, position: [f32; 2]) -> Result<NodeId> {
        let id = NodeId::new(*self.next_node_id);
        *self.next_node_id += 1;

        self.node_specs.insert(id, spec_key.to_string());
        self.patch.created_nodes.push(CreatedNode {
            id,
            spec_key: spec_key.to_string(),
            position,
        });

        Ok(id)
    }

    fn delete_node(&mut self, node: NodeId) -> Result<()> {
        self.patch.deleted_nodes.push(node);
        Ok(())
    }

    fn set_input_value(&mut self, node: NodeId, port_key: &str, value: PortValue) -> Result<()> {
        self.patch
            .input_values
            .push((node, port_key.to_string(), value));
        Ok(())
    }

    fn connect(&mut self, from: PortRef, to: PortRef) -> Result<ConnectionId> {
        self.patch.connections.push((from, to));
        Ok(ConnectionId::new(self.patch.connections.len() as u64))
    }

    fn disconnect(&mut self, connection: ConnectionId) -> Result<()> {
        self.patch.disconnected.push(connection);
        Ok(())
    }
}

struct ImportAssets<'a> {
    patch: &'a mut ScenePatch,
    next_asset_id: &'a mut u64,
}

impl<'a> AssetStore for ImportAssets<'a> {
    fn register_blob(&mut self, name: &str, mime: &str, bytes: &[u8]) -> Result<AssetId> {
        let id = AssetId::new(*self.next_asset_id);
        *self.next_asset_id += 1;

        self.patch.created_assets.push(CreatedAsset {
            id,
            name: name.to_string(),
            mime: mime.to_string(),
            bytes: bytes.to_vec(),
        });

        Ok(id)
    }
}

struct ImportProgress<'a> {
    patch: &'a mut ScenePatch,
}

impl<'a> ProgressReporter for ImportProgress<'a> {
    fn report(&mut self, progress: f32, message: Option<&str>) {
        self.patch
            .progress
            .push((progress, message.map(|s| s.to_string())));
    }
}

struct ImportDiagnostics<'a> {
    patch: &'a mut ScenePatch,
}

impl<'a> DiagnosticSink for ImportDiagnostics<'a> {
    fn info(&mut self, message: &str) {
        self.patch.diagnostics.push(format!("info: {message}"));
    }

    fn warn(&mut self, message: &str) {
        self.patch.diagnostics.push(format!("warn: {message}"));
    }

    fn error(&mut self, message: &str) {
        self.patch.diagnostics.push(format!("error: {message}"));
    }
}

impl<'a> ImportContext for ImportSession<'a> {
    fn scene(&mut self) -> &mut dyn SceneWrite {
        panic!("use scoped accessors below");
    }

    fn assets(&mut self) -> &mut dyn AssetStore {
        panic!("use scoped accessors below");
    }

    fn progress(&mut self) -> &mut dyn ProgressReporter {
        panic!("use scoped accessors below");
    }

    fn diagnostics(&mut self) -> &mut dyn DiagnosticSink {
        panic!("use scoped accessors below");
    }
}

impl<'a> ImportSession<'a> {
    pub fn scene_ctx(&'a mut self) -> ImportScene<'a> {
        ImportScene {
            patch: self.patch,
            next_node_id: &mut self.next_node_id,
            node_specs: &mut self.node_specs,
        }
    }

    pub fn assets_ctx(&'a mut self) -> ImportAssets<'a> {
        ImportAssets {
            patch: self.patch,
            next_asset_id: &mut self.next_asset_id,
        }
    }

    pub fn progress_ctx(&'a mut self) -> ImportProgress<'a> {
        ImportProgress { patch: self.patch }
    }

    pub fn diagnostics_ctx(&'a mut self) -> ImportDiagnostics<'a> {
        ImportDiagnostics { patch: self.patch }
    }
}
