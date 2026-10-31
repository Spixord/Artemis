use crate::state::PLUGIN_REGISTRY;
use artemis_plugin_api::PluginError;

pub fn plugin_command(
    plugin_id: &str,
    command: &str,
    payload: &[u8],
) -> Result<Vec<u8>, PluginError> {
    PLUGIN_REGISTRY.with(|slot| {
        let mut slot = slot.borrow_mut();

        let registry = slot
            .as_mut()
            .ok_or_else(|| PluginError::Internal("plugin registry is not initialized".into()))?;

        registry.handle_command(plugin_id, command, payload)
    })
}
