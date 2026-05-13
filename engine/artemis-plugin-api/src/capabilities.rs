use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[non_exhaustive]
pub enum Capability {
    RegisterNodes,
    ImportAssets,
    ExportAssets,
    ReadScene,
    WriteScene,
    BackgroundJobs,
    Diagnostics,
    UiPanels,
    FilesystemAccess,
    NetworkAccess,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
pub struct PluginCapabilities {
    enabled: BTreeSet<Capability>,
}

impl PluginCapabilities {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn with(mut self, cap: Capability) -> Self {
        self.enabled.insert(cap);
        self
    }

    pub fn insert(&mut self, cap: Capability) {
        self.enabled.insert(cap);
    }

    pub fn contains(&self, cap: Capability) -> bool {
        self.enabled.contains(&cap)
    }

    pub fn iter(&self) -> impl Iterator<Item = &Capability> {
        self.enabled.iter()
    }
}
