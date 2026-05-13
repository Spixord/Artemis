use crate::core::plugin::schema::PluginSchema;
use artemis_plugin_api::{
    ApiVersion, ExporterSpec, ImporterSpec, Plugin, PluginCatalog, PluginError, PluginId,
    PluginManifest, PluginRegistrar, Result, SdkCompatibility, VersionRange,
};
use std::collections::BTreeMap;

pub const CORE_PLUGIN_API_VERSION: ApiVersion = ApiVersion::new(0, 1, 0);

pub struct PluginHost {
    manifest_index: BTreeMap<PluginId, PluginManifest>,
    catalog: PluginCatalog,
}

impl PluginHost {
    pub fn new() -> Self {
        Self {
            manifest_index: BTreeMap::new(),
            catalog: PluginCatalog::new(),
        }
    }

    pub fn register_plugin(&mut self, plugin: &dyn Plugin) -> Result<()> {
        let manifest = plugin.manifest().clone();
        manifest.validate().map_err(PluginError::InvalidManifest)?;

        if !manifest.sdk.contains(CORE_PLUGIN_API_VERSION) {
            return Err(PluginError::UnsupportedApiVersion {
                plugin: manifest.id,
                required: manifest.sdk,
                actual: CORE_PLUGIN_API_VERSION,
            });
        }

        plugin.register(&mut self.catalog)?;

        self.manifest_index.insert(manifest.id, manifest);
        Ok(())
    }

    pub fn register_importer(&mut self, spec: ImporterSpec) -> Result<()> {
        self.catalog.register_importer(spec)
    }

    pub fn register_exporter(&mut self, spec: ExporterSpec) -> Result<()> {
        self.catalog.register_exporter(spec)
    }

    pub fn catalog(&self) -> &PluginCatalog {
        &self.catalog
    }

    pub fn schema(&self) -> PluginSchema {
        PluginSchema::from_catalog(&self.catalog, &self.manifest_index)
    }
}
