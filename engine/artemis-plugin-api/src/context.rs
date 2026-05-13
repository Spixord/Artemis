use crate::{AssetId, ConnectionId, NodeId, PluginError, PortRef, PortValue, Result};

pub trait SceneRead {
    fn scene_name(&self) -> &str;
    fn list_nodes(&self) -> Vec<NodeId>;
    fn node_spec_key(&self, node: NodeId) -> Option<&str>;
}

pub trait SceneWrite: SceneRead {
    fn create_node(&mut self, spec_key: &str, position: [f32; 2]) -> Result<NodeId>;
    fn delete_node(&mut self, node: NodeId) -> Result<()>;
    fn set_input_value(&mut self, node: NodeId, port_key: &str, value: PortValue) -> Result<()>;
    fn connect(&mut self, from: PortRef, to: PortRef) -> Result<ConnectionId>;
    fn disconnect(&mut self, connection: ConnectionId) -> Result<()>;
}

pub trait AssetStore {
    fn register_blob(&mut self, name: &str, mime: &str, bytes: &[u8]) -> Result<AssetId>;
}

pub trait ProgressReporter {
    fn report(&mut self, progress: f32, message: Option<&str>);
}

pub trait DiagnosticSink {
    fn info(&mut self, message: &str);
    fn warn(&mut self, message: &str);
    fn error(&mut self, message: &str);
}

pub trait ImportContext {
    fn scene(&mut self) -> &mut dyn SceneWrite;
    fn assets(&mut self) -> &mut dyn AssetStore;
    fn progress(&mut self) -> &mut dyn ProgressReporter;
    fn diagnostics(&mut self) -> &mut dyn DiagnosticSink;
}

pub trait ExportContext {
    fn scene(&self) -> &dyn SceneRead;
    fn assets(&self) -> &dyn AssetStore;
    fn progress(&mut self) -> &mut dyn ProgressReporter;
    fn diagnostics(&mut self) -> &mut dyn DiagnosticSink;
}
