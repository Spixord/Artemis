use crate::{NodeDeclaration, PluginContext, PluginError, PluginManifest, PluginResult};

pub trait Plugin: Send + Sync + 'static {
    fn manifest(&self) -> PluginManifest;

    fn on_register(&mut self, ctx: PluginContext) -> PluginResult<()>;

    fn node_declarations(&self) -> Vec<NodeDeclaration>;

    fn on_shutdown(&mut self) {}

    fn handle_command(&mut self, command: &str, payload: &[u8]) -> PluginResult<Vec<u8>> {
        let _ = (command, payload);
        Err(PluginError::Unsupported(command.to_string()))
    }
}
