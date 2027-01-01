mod modes;

use crate::core::shading::shading::ShadingMode;

const WGSL_COMMON: &str = include_str!("common.wgsl");
const WGSL_MATERIAL_VERTEX: &str = include_str!("modes/material.wgsl");

pub fn assemble_shader(mode: ShadingMode) -> String {
    match mode {
        ShadingMode::Matcap => {
            format!(
                "{common}\n{mode}",
                common = WGSL_COMMON,
                mode = include_str!("modes/matcap.wgsl"),
            )
        }

        ShadingMode::Material => {
            panic!(
                "MaterialX requires runtime fragment WGSL; \
                 call assemble_materialx_shader()"
            );
        }
    }
}

pub fn assemble_materialx_shader(fragment_wgsl: &str) -> String {
    format!(
        "{common}\n{vertex}\n{fragment}",
        common = WGSL_COMMON,
        vertex = WGSL_MATERIAL_VERTEX,
        fragment = fragment_wgsl,
    )
}
