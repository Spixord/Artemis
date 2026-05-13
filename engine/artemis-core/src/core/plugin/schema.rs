use artemis_plugin_api::{
    ExporterSpec, ImporterSpec, NodeSpec, PluginCatalog, PluginId, PluginManifest,
};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PluginSchema {
    pub manifests: BTreeMap<PluginId, PluginManifest>,
    pub nodes: BTreeMap<String, NodeSpec>,
    pub importers: BTreeMap<String, ImporterSpec>,
    pub exporters: BTreeMap<String, ExporterSpec>,
}

impl PluginSchema {
    pub fn from_catalog(
        catalog: &PluginCatalog,
        manifests: &BTreeMap<PluginId, PluginManifest>,
    ) -> Self {
        Self {
            manifests: manifests.clone(),
            nodes: catalog.nodes.clone(),
            importers: catalog.importers.clone(),
            exporters: catalog.exporters.clone(),
        }
    }
}
