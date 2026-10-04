/// Core gives this to the plugin during registration.
/// Plugin uses it to store anything it needs at runtime.
pub struct PluginContext {
    pub plugin_id: u32,
    pub opcode_base: u32,
    pub handle_type_base: u32,
    pub event_bus: &'static dyn EventBus,
    pub _opaque: (),
}

pub trait EventBus: Send + Sync {
    fn subscribe(&self, event: &'static str, cb: Box<dyn Fn(&dyn std::any::Any) + Send + Sync>);
    fn emit(&self, event: &'static str, data: &dyn std::any::Any);
}
