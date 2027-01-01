use crate::core::engine::ArtemisCore;
use artemis_plugin_api::PluginError;

pub fn plugin_command(
    engine: &mut ArtemisCore,
    plugin_id: &str,
    command: &str,
    payload: &[u8],
) -> Result<Vec<u8>, PluginError> {
    engine
        .plugins_mut()
        .handle_command(plugin_id, command, payload)
}
