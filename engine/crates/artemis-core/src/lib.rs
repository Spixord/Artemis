pub mod core;
mod state;

use self::core::nodes::render::states::render::RenderState;
use crate::core::error::ArtemisError;
use crate::core::plugin::event_bus::NO_OP_BUS;
use crate::core::plugin::registry::PluginRegistry;
use crate::core::registry::{CORE_REGISTRY, OP_REGISTRY};
use crate::state::{PLUGIN_REGISTRY, RENDER_STATE};
use web_sys::{GpuDevice, GpuQueue};

pub async fn init_engine(device: GpuDevice, queue: GpuQueue) -> Result<(), ArtemisError> {
    console_error_panic_hook::set_once();

    let _ = &*CORE_REGISTRY;
    let _ = &*OP_REGISTRY;

    let registry = PluginRegistry::initialize(&NO_OP_BUS)?;

    let gpu = RenderState::new(device, queue).map_err(ArtemisError::GpuInitialization)?;

    PLUGIN_REGISTRY.with(|slot| {
        *slot.borrow_mut() = Some(registry);
    });

    RENDER_STATE.with(|slot| {
        *slot.borrow_mut() = Some(gpu);
    });

    Ok(())
}
