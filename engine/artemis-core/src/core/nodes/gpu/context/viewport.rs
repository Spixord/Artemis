use crate::core::nodes::gpu::context::{canvas, grid};
use wasm_bindgen::JsValue;
use web_sys::{
    GpuBindGroup, GpuBindGroupLayout, GpuBuffer, GpuCanvasContext, GpuDevice, GpuQueue,
    GpuRenderPipeline, GpuTextureFormat, GpuTextureView,
};

pub struct ViewportState {
    camera: canvas::CameraState,
    grid: grid::GridState,
    canvas: canvas::CanvasState,
}

impl ViewportState {
    pub(super) fn new(device: &GpuDevice) -> Result<Self, JsValue> {
        let mut camera = canvas::CameraState::new(device)?;
        camera.rebuild_bind_group(device)?;

        Ok(Self {
            camera,
            grid: grid::GridState::new(device)?,
            canvas: canvas::CanvasState::new(),
        })
    }

    pub(super) fn set_canvas_context(
        &mut self,
        device: &GpuDevice,
        ctx: GpuCanvasContext,
        format: GpuTextureFormat,
        width: u32,
        height: u32,
    ) -> Result<(), JsValue> {
        self.canvas
            .set_canvas_context(device, ctx, format, width, height)?;

        self.grid
            .rebuild_pipeline(device, format, self.canvas.sample_count())?;

        Ok(())
    }

    pub(super) fn on_canvas_resize(
        &mut self,
        device: &GpuDevice,
        width: u32,
        height: u32,
    ) -> Result<(), JsValue> {
        self.canvas.on_canvas_resize(device, width, height)
    }

    pub(super) fn set_grid_visible(&mut self, visible: bool) {
        self.grid.set_visible(visible);
    }

    pub(super) fn get_grid_visible(&self) -> bool {
        self.grid.visible()
    }

    pub fn camera_bind_group(&self) -> Result<&GpuBindGroup, JsValue> {
        self.camera.camera_bind_group()
    }

    pub fn camera_layout(&self) -> &GpuBindGroupLayout {
        self.camera.camera_layout()
    }

    pub(super) fn camera_buffer(&self) -> &GpuBuffer {
        self.camera.camera_buffer()
    }

    pub(super) fn canvas_context(&self) -> Option<&GpuCanvasContext> {
        self.canvas.canvas_context()
    }

    pub fn swapchain_format(&self) -> Option<&GpuTextureFormat> {
        self.canvas.swapchain_format()
    }

    pub fn sample_count(&self) -> u32 {
        self.canvas.sample_count()
    }

    pub fn canvas_width(&self) -> u32 {
        self.canvas.canvas_width()
    }

    pub fn canvas_height(&self) -> u32 {
        self.canvas.canvas_height()
    }

    pub(super) fn msaa_color_view(&self) -> Option<&GpuTextureView> {
        self.canvas.msaa_color_view()
    }

    pub(super) fn msaa_depth_view(&self) -> Option<&GpuTextureView> {
        self.canvas.msaa_depth_view()
    }

    pub(super) fn depth_view(&self) -> Option<&GpuTextureView> {
        self.canvas.depth_view()
    }

    pub(super) fn grid_pipeline(&self) -> Result<&GpuRenderPipeline, JsValue> {
        self.grid.pipeline()
    }

    pub(super) fn grid_bind_group(&self) -> &GpuBindGroup {
        self.grid.bind_group()
    }

    pub(super) fn write_uniform(
        &self,
        queue: &GpuQueue,
        inv_view_proj: &[f32; 16],
        scale: f32,
    ) -> Result<(), JsValue> {
        self.grid.write_uniform(queue, inv_view_proj, scale)
    }
}
