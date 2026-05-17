use crate::core::error::ArtemisError;
use artemis_plugin_api::{NodeDeclaration, Plugin, PluginContext, registration::PluginRegistrar};
use std::collections::HashMap;

const CORE_OPCODE_RANGE_END: u32 = 1000;
const OPCODES_PER_PLUGIN: u32 = 512; // max 512 node types per plugin
const HANDLE_TYPES_PER_PLUGIN: u32 = 64;

pub struct RegisteredPlugin {
    pub instance: Box<dyn Plugin>,
    pub plugin_id: u32,
    pub opcode_base: u32,
    pub handle_type_base: u32,
    pub nodes: HashMap<u32, NodeDeclaration>,
}

pub struct PluginRegistry {
    plugins: Vec<RegisteredPlugin>,
    opcode_map: HashMap<u32, usize>,
}

impl PluginRegistry {
    pub fn initialize(
        event_bus: &'static dyn artemis_plugin_api::EventBus,
    ) -> Result<Self, ArtemisError> {
        let mut registry = PluginRegistry {
            plugins: Vec::new(),
            opcode_map: HashMap::new(),
        };

        for (idx, registrar) in inventory::iter::<PluginRegistrar>().enumerate() {
            web_sys::console::log_1(&format!("initialize idx: {:?}", idx).into());
            let plugin_id = idx as u32;
            let opcode_base = CORE_OPCODE_RANGE_END + (idx as u32) * OPCODES_PER_PLUGIN;
            let handle_type_base = (idx as u32) * HANDLE_TYPES_PER_PLUGIN;

            let ctx = PluginContext {
                plugin_id,
                opcode_base,
                handle_type_base,
                event_bus,
                _opaque: (),
            };

            let mut instance = (registrar.factory)();
            let manifest = instance.manifest();

            instance
                .on_register(ctx)
                .map_err(|source| ArtemisError::PluginRegistration {
                    id: manifest.id,
                    source,
                })?;

            let declarations = instance.node_declarations();
            let mut nodes = HashMap::new();

            for (node_idx, decl) in declarations.into_iter().enumerate() {
                let absolute_opcode = opcode_base + node_idx as u32;
                // Collision guard
                if let Some(&existing_idx) = registry.opcode_map.get(&absolute_opcode) {
                    let existing_id = registry.plugins[existing_idx].instance.manifest().id;
                    return Err(ArtemisError::OpcodeCollision(
                        absolute_opcode,
                        manifest.id,
                        existing_id,
                    ));
                }
                registry.opcode_map.insert(absolute_opcode, idx);
                nodes.insert(absolute_opcode, decl);
            }

            registry.plugins.push(RegisteredPlugin {
                instance,
                plugin_id,
                opcode_base,
                handle_type_base,
                nodes,
            });

            web_sys::console::log_1(
                &format!(
                    "Registered plugin '{:?}' (id={:?}, opcodes={:?}..{:?})",
                    manifest.id,
                    plugin_id,
                    opcode_base,
                    opcode_base + OPCODES_PER_PLUGIN - 1
                )
                .into(),
            );
        }

        Ok(registry)
    }

    /// Called by tape evaluator for any opcode >= CORE_OPCODE_RANGE_END
    pub fn eval_node(
        &mut self,
        opcode: u32,
        inputs: &[artemis_plugin_api::PortValue],
        eval_ctx: &mut artemis_plugin_api::NodeEvalContext,
    ) -> Result<Vec<artemis_plugin_api::PortValue>, ArtemisError> {
        let plugin_idx = self
            .opcode_map
            .get(&opcode)
            .copied()
            .ok_or(ArtemisError::UnknownOpcode(opcode))?;

        let rp = &self.plugins[plugin_idx];
        let decl = rp
            .nodes
            .get(&opcode)
            .ok_or(ArtemisError::UnknownOpcode(opcode))?;
        let plugin_id_str = rp.instance.manifest().id;

        (decl.eval_fn)(inputs, eval_ctx).map_err(|source| ArtemisError::NodeEval {
            opcode,
            plugin: plugin_id_str,
            source,
        })
    }

    pub fn dispatch_command(
        &mut self,
        plugin_id_str: &str,
        command: &str,
        payload: &[u8],
    ) -> Result<Vec<u8>, ArtemisError> {
        let rp = self
            .plugins
            .iter_mut()
            .find(|p| p.instance.manifest().id == plugin_id_str)
            .ok_or(ArtemisError::BadPayload)?;

        let plugin_static_id: &'static str = rp.instance.manifest().id;

        rp.instance
            .handle_command(command, payload)
            .map_err(|source| ArtemisError::PluginCommand {
                plugin: plugin_static_id,
                source,
            })
    }
}
