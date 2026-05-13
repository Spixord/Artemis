use crate::{ApiVersion, PluginCapabilities, PluginId, VersionRange};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[non_exhaustive]
pub enum PluginEntry {
    WasmModule { module: String },
    NativeLibrary { library: String },
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PluginManifest {
    pub id: PluginId,
    pub name: String,
    pub version: ApiVersion,
    pub sdk: VersionRange,
    pub entry: PluginEntry,
    pub capabilities: PluginCapabilities,
    pub author: Option<String>,
    pub description: Option<String>,
    pub homepage: Option<String>,
    pub license: Option<String>,
}

impl PluginManifest {
    pub fn validate(&self) -> Result<(), String> {
        if self.name.trim().is_empty() {
            return Err("plugin name is empty".to_string());
        }
        if matches!(&self.entry, PluginEntry::WasmModule { module } if module.trim().is_empty()) {
            return Err("wasm module path is empty".to_string());
        }
        if matches!(&self.entry, PluginEntry::NativeLibrary { library } if library.trim().is_empty())
        {
            return Err("native library path is empty".to_string());
        }
        Ok(())
    }
}
