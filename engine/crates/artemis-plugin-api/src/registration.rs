use crate::plugin::Plugin;

/// Static registration entry; one per plugin crate, at link time
pub struct PluginRegistrar {
    pub factory: fn() -> Box<dyn Plugin>,
}

inventory::collect!(PluginRegistrar);

/// Convenience macro used in every plugin crate
#[macro_export]
macro_rules! register_plugin {
    ($ty:ty) => {
        ::inventory::submit! {
            artemis_plugin_api::registration::PluginRegistrar {
                factory: || Box::new(<$ty as ::std::default::Default>::default()),
            }
        }
    };
}
