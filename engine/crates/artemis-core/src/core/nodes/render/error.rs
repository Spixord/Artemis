use crate::core::debugging::error::DebugError;
use crate::core::nodes::render::states::geometry::error::GeometryError;
use crate::core::nodes::render::states::outline::error::OutlineError;
use crate::core::nodes::render::states::overlay::error::OverlayError;
use crate::core::nodes::render::states::scene::error::SceneError;
use crate::core::nodes::render::states::shading::error::ShadingError;
use crate::core::nodes::render::states::shading::materialx::error::MaterialXError;
use crate::core::nodes::render::states::viewport::error::ViewportError;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum RenderError {
    #[error(transparent)]
    Debug(#[from] DebugError),

    #[error(transparent)]
    Geometry(#[from] GeometryError),

    #[error(transparent)]
    MaterialX(#[from] MaterialXError),

    #[error(transparent)]
    Outline(#[from] OutlineError),

    #[error(transparent)]
    Overlay(#[from] OverlayError),

    #[error(transparent)]
    Scene(#[from] SceneError),

    #[error(transparent)]
    Shading(#[from] ShadingError),

    #[error(transparent)]
    Viewport(#[from] ViewportError),

    #[error("GPU operation failed: {0}")]
    GpuOperation(String),

    #[error(
        "invalid scene batch range: first_instance={first_instance}, \
     instance_count={instance_count}, object_count={object_count}"
    )]
    InvalidSceneBatchRange {
        first_instance: u32,
        instance_count: u32,
        object_count: usize,
    },

    #[error("render pipeline operation failed: {0}")]
    Pipeline(String),

    #[error("Render State is unavailable")]
    RenderStateUnavailable,

    #[error("shading resource is unavailable: {0}")]
    ShadingResourceUnavailable(&'static str),
}
