use crate::core::debugging::recorder::DebugRecorder;
use crate::core::plugin::registry::PluginRegistry;
use crate::core::runtime::types::ExecutionState;

pub struct ArtemisCore {
    execution: ExecutionState,
    plugins: PluginRegistry,
    debug: DebugRecorder,
}

impl ArtemisCore {
    pub fn new(execution: ExecutionState, plugins: PluginRegistry, debug: DebugRecorder) -> Self {
        Self {
            execution,
            plugins,
            debug,
        }
    }

    pub fn execution(&self) -> &ExecutionState {
        &self.execution
    }

    pub fn execution_mut(&mut self) -> &mut ExecutionState {
        &mut self.execution
    }

    pub fn plugins(&self) -> &PluginRegistry {
        &self.plugins
    }

    pub fn plugins_mut(&mut self) -> &mut PluginRegistry {
        &mut self.plugins
    }

    pub fn debug(&self) -> &DebugRecorder {
        &self.debug
    }

    pub fn debug_mut(&mut self) -> &mut DebugRecorder {
        &mut self.debug
    }

    pub(crate) fn execution_and_plugins(&mut self) -> (&mut ExecutionState, &PluginRegistry) {
        (&mut self.execution, &self.plugins)
    }
}
