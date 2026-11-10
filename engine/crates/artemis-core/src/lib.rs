pub mod core;
use self::core::nodes::render::states::render::RenderState;
use crate::core::debugging::recorder::DebugRecorder;
use crate::core::engine::ArtemisCore;
use crate::core::error::ArtemisError;
use crate::core::plugin::event_bus::NO_OP_BUS;
use crate::core::plugin::registry::PluginRegistry;
use crate::core::registry::{CORE_REGISTRY, OP_REGISTRY};
use crate::core::runtime::types::ExecutionState;
use web_sys::{GpuDevice, GpuQueue};

pub fn initialize_engine() -> Result<ArtemisCore, ArtemisError> {
    let _ = &*CORE_REGISTRY;
    let _ = &*OP_REGISTRY;

    let plugins = PluginRegistry::initialize(&NO_OP_BUS)?;

    let execution = ExecutionState::default();
    let debug = DebugRecorder::default();

    Ok(ArtemisCore::new(execution, plugins, debug))
}

pub fn initialize_renderer(
    device: GpuDevice,
    queue: GpuQueue,
) -> Result<RenderState, ArtemisError> {
    RenderState::new(device, queue).map_err(ArtemisError::GpuInitialization)
}
