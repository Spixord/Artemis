use crate::core::nodes::render::states::viewport::outline::error::OutlineError;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum ViewportError {
    #[error(transparent)]
    Outline(#[from] OutlineError),

    #[error("viewport {0} was not found")]
    NotFound(u32),

    #[error("camera error: {0}")]
    Camera(String),

    #[error("canvas error: {0}")]
    Canvas(String),

    #[error("grid error: {0}")]
    Grid(String),

    #[error("camera bind group is unavailable")]
    CameraBindGroupUnavailable,

    #[error("grid pipeline is unavailable")]
    GridPipelineUnavailable,

    #[error("canvas context is unavailable")]
    CanvasContextUnavailable,

    #[error("swapchain format is unavailable")]
    SwapchainFormatUnavailable,

    #[error("MSAA color view is unavailable")]
    MsaaColorViewUnavailable,

    #[error("MSAA depth view is unavailable")]
    MsaaDepthViewUnavailable,

    #[error("depth view is unavailable")]
    DepthViewUnavailable,
}
