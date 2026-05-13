use serde::{Deserialize, Serialize};
use std::fmt;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
pub struct ApiVersion {
    pub major: u32,
    pub minor: u32,
    pub patch: u32,
}

impl ApiVersion {
    pub const fn new(major: u32, minor: u32, patch: u32) -> Self {
        Self {
            major,
            minor,
            patch,
        }
    }
}

impl fmt::Display for ApiVersion {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}.{}.{}", self.major, self.minor, self.patch)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct VersionRange {
    pub min: ApiVersion,
    pub max: Option<ApiVersion>,
}

impl VersionRange {
    pub const fn any(min: ApiVersion) -> Self {
        Self { min, max: None }
    }

    pub const fn between(min: ApiVersion, max: ApiVersion) -> Self {
        Self {
            min,
            max: Some(max),
        }
    }

    pub fn contains(&self, v: ApiVersion) -> bool {
        if v < self.min {
            return false;
        }
        if let Some(max) = self.max {
            v <= max
        } else {
            true
        }
    }
}

impl fmt::Display for VersionRange {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self.max {
            Some(max) => write!(f, "{}..={}", self.min, max),
            None => write!(f, "{}..", self.min),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct SdkCompatibility {
    pub api: VersionRange,
    pub plugin_sdk: VersionRange,
}
