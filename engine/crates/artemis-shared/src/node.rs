use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum DisplayBinding {
    Input { port: u32 },
    Output { port: u32 },
    None,
}

impl Default for DisplayBinding {
    fn default() -> Self {
        DisplayBinding::None
    }
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct ViewSemantics {
    #[serde(default)]
    pub display: DisplayBinding,
    #[serde(default)]
    pub overlay: DisplayBinding,
    #[serde(default = "default_true")]
    pub pickable: bool,
}

impl Default for ViewSemantics {
    fn default() -> Self {
        Self {
            display: DisplayBinding::None,
            overlay: DisplayBinding::None,
            pickable: true,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, Default)]
pub enum ExecutionPolicy {
    #[default]
    Always,
    Incremental,
}
