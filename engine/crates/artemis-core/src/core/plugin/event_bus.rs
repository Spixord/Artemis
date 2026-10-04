use artemis_plugin_api::EventBus;

pub struct NoOpEventBus;

impl EventBus for NoOpEventBus {
    fn subscribe(&self, _event: &'static str, _cb: Box<dyn Fn(&dyn std::any::Any) + Send + Sync>) {}
    fn emit(&self, _event: &'static str, _data: &dyn std::any::Any) {}
}

pub static NO_OP_BUS: NoOpEventBus = NoOpEventBus;
