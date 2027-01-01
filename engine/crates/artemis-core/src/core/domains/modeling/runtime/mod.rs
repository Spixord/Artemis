use crate::core::domains::modeling::runtime::edit::{bevel, inset};
use crate::core::nodes::types::OpCode;
use crate::core::runtime::executor::handler::OpRegistry;
use edit::extrude;

pub mod edit;
pub mod input;
pub mod output;
pub mod selection;

pub fn register_modeling_ops(op_registry: &mut OpRegistry) {
    op_registry.register(OpCode::SourceProxy, input::ops::source_proxy_handler);
    op_registry.register(
        OpCode::SelectElements,
        selection::ops::selection_group_handler,
    );
    op_registry.register(OpCode::Extrude, extrude::ops::extrude_handler);
    op_registry.register(OpCode::Inset, inset::ops::inset_handler);
    op_registry.register(OpCode::Bevel, bevel::ops::bevel_handler);
}
