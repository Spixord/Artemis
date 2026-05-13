use crate::{
    ExporterSpec, ImporterSpec, NodeSpec, NodeSpecId, PluginError, PluginManifest, Result,
};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

pub trait NodeRegistry {
    fn register_node(&mut self, spec: NodeSpec) -> Result<NodeSpecId>;
}

pub trait PluginRegistrar: NodeRegistry {
    fn register_importer(&mut self, spec: ImporterSpec) -> Result<()>;
    fn register_exporter(&mut self, spec: ExporterSpec) -> Result<()>;
}

pub trait Plugin {
    fn manifest(&self) -> &PluginManifest;
    fn register(&self, registry: &mut dyn PluginRegistrar) -> Result<()>;
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct PluginCatalog {
    pub nodes: BTreeMap<String, NodeSpec>,
    pub importers: BTreeMap<String, ImporterSpec>,
    pub exporters: BTreeMap<String, ExporterSpec>,
}

impl PluginCatalog {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn get_node(&self, key: &str) -> Option<&NodeSpec> {
        self.nodes.get(key)
    }

    pub fn get_importer(&self, key: &str) -> Option<&ImporterSpec> {
        self.importers.get(key)
    }

    pub fn get_exporter(&self, key: &str) -> Option<&ExporterSpec> {
        self.exporters.get(key)
    }
}

impl NodeRegistry for PluginCatalog {
    fn register_node(&mut self, spec: NodeSpec) -> Result<NodeSpecId> {
        if self.nodes.contains_key(&spec.key) {
            return Err(PluginError::DuplicateRegistration(format!(
                "node key `{}`",
                spec.key
            )));
        }

        let id = spec.id;
        self.nodes.insert(spec.key.clone(), spec);
        Ok(id)
    }
}

impl PluginRegistrar for PluginCatalog {
    fn register_importer(&mut self, spec: ImporterSpec) -> Result<()> {
        if self.importers.contains_key(&spec.id) {
            return Err(PluginError::DuplicateRegistration(format!(
                "importer id `{}`",
                spec.id
            )));
        }
        self.importers.insert(spec.id.clone(), spec);
        Ok(())
    }

    fn register_exporter(&mut self, spec: ExporterSpec) -> Result<()> {
        if self.exporters.contains_key(&spec.id) {
            return Err(PluginError::DuplicateRegistration(format!(
                "exporter id `{}`",
                spec.id
            )));
        }
        self.exporters.insert(spec.id.clone(), spec);
        Ok(())
    }
}
