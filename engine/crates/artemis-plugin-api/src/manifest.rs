#[derive(Debug, Clone)]
pub struct PluginManifest {
    pub id: &'static str,
    pub display_name: &'static str,
    pub version: (u32, u32, u32),
    pub author: &'static str,
    pub description: &'static str,
    pub api_version_min: u32,
}
