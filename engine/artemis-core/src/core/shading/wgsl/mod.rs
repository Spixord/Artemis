mod common;
mod modes;

use crate::core::shading::shading::ShadingMode;
pub(crate) use crate::core::shading::wgsl::common::{WGSL_COMMON, WGSL_FRAGMENT_MAIN, WGSL_VERTEX};
use crate::core::shading::wgsl::modes::WGSL_MODE_MATCAP;

/// Assembles a complete WGSL shader source for the given ShadingMode.
/// Called once per mode during pipeline construction, result is handed
/// directly to create_shader_module
pub fn assemble_shader(mode: ShadingMode) -> String {
    format!(
        "{common}\n{mode}\n{vertex}\n{fragment}",
        common = WGSL_COMMON,
        mode = mode_wgsl(mode),
        vertex = WGSL_VERTEX,
        fragment = WGSL_FRAGMENT_MAIN,
    )
}

/// Whether this mode needs a group(1) bind group (mode-specific resources like textures).
/// Backend uses this to build the correct pipeline layout — no group(1) means
/// the pipeline layout only has one bind group layout entry.
pub fn mode_needs_group1(mode: ShadingMode) -> bool {
    match mode {
        ShadingMode::Matcap => true,
    }
}

fn mode_wgsl(mode: ShadingMode) -> &'static str {
    match mode {
        ShadingMode::Matcap => WGSL_MODE_MATCAP,
    }
}
