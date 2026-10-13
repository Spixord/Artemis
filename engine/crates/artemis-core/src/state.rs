use crate::core::debugging::recorder::DebugRecorder;
use crate::core::nodes::render::error::RenderError;
use crate::core::nodes::render::states::render::RenderState;
use crate::core::plugin::registry::PluginRegistry;
use crate::core::runtime::types::ExecutionState;
use std::cell::RefCell;

thread_local! {
    pub(crate) static RENDER_STATE: RefCell<Option<RenderState>> =
        RefCell::new(None);

    pub(crate) static EXECUTION_STATE: RefCell<ExecutionState> =
        RefCell::new(ExecutionState::default());

    pub(crate) static PLUGIN_REGISTRY: RefCell<Option<PluginRegistry>> =
        RefCell::new(None);

    pub(crate) static DEBUG: RefCell<DebugRecorder> =
        RefCell::default();
}

pub(crate) fn with_render_state<R>(
    f: impl FnOnce(&mut RenderState) -> Result<R, RenderError>,
) -> Result<R, RenderError> {
    RENDER_STATE.with(|state| {
        let mut state = state.borrow_mut();

        let render = state.as_mut().ok_or(RenderError::RenderStateUnavailable)?;

        f(render)
    })
}
