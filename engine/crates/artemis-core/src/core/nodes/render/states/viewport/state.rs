use crate::core::nodes::render::gmesh::GMesh;
use crate::core::nodes::render::states::viewport::error::ViewportError;
use crate::core::nodes::render::states::viewport::{canvas, grid, outline};
use crate::core::util::js::js_error_message;
use web_sys::{
    GpuBindGroup, GpuBindGroupLayout, GpuBuffer, GpuCanvasContext, GpuDevice, GpuQueue,
    GpuRenderPipeline, GpuTextureFormat, GpuTextureView,
};

pub struct ViewportState {
    camera: canvas::CameraState,
    grid: grid::GridState,
    canvas: canvas::CanvasState,
    outline: outline::state::OutlineState,
}

impl ViewportState {
    pub fn new(device: &GpuDevice) -> Result<Self, ViewportError> {
        let mut camera = canvas::CameraState::new(device)
            .map_err(|error| ViewportError::Camera(js_error_message(error)))?;
        camera
            .rebuild_bind_group(device)
            .map_err(|error| ViewportError::Camera(js_error_message(error)))?;

        let grid = grid::GridState::new(device)
            .map_err(|error| ViewportError::Grid(js_error_message(error)))?;

        Ok(Self {
            camera,
            grid,
            canvas: canvas::CanvasState::new(),
            outline: outline::state::OutlineState::new(),
        })
    }

    pub fn set_canvas_context(
        &mut self,
        device: &GpuDevice,
        ctx: GpuCanvasContext,
        format: GpuTextureFormat,
        width: u32,
        height: u32,
    ) -> Result<(), ViewportError> {
        self.canvas
            .set_canvas_context(device, ctx, format, width, height)
            .map_err(|error| ViewportError::Canvas(js_error_message(error)))?;

        self.grid
            .rebuild_pipeline(device, format, self.canvas.sample_count())
            .map_err(|error| ViewportError::Grid(js_error_message(error)))?;

        Ok(())
    }

    pub fn on_canvas_resize(
        &mut self,
        device: &GpuDevice,
        width: u32,
        height: u32,
    ) -> Result<(), ViewportError> {
        self.canvas
            .on_canvas_resize(device, width, height)
            .map_err(|error| ViewportError::Canvas(js_error_message(error)))?;

        self.outline.reset_for_canvas_resize();

        Ok(())
    }

    pub fn set_grid_visible(&mut self, visible: bool) {
        self.grid.set_visible(visible);
    }

    pub fn get_grid_visible(&self) -> bool {
        self.grid.visible()
    }

    pub fn camera_bind_group(&self) -> Result<&GpuBindGroup, ViewportError> {
        self.camera
            .camera_bind_group()
            .map_err(|_| ViewportError::CameraBindGroupUnavailable)
    }

    pub fn camera_layout(&self) -> &GpuBindGroupLayout {
        self.camera.camera_layout()
    }

    pub fn camera_buffer(&self) -> &GpuBuffer {
        self.camera.camera_buffer()
    }

    pub fn canvas_context(&self) -> Result<&GpuCanvasContext, ViewportError> {
        self.canvas
            .canvas_context()
            .ok_or(ViewportError::CanvasContextUnavailable)
    }

    pub fn swapchain_format(&self) -> Result<&GpuTextureFormat, ViewportError> {
        self.canvas
            .swapchain_format()
            .ok_or(ViewportError::SwapchainFormatUnavailable)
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

    pub fn msaa_color_view(&self) -> Option<&GpuTextureView> {
        self.canvas.msaa_color_view()
    }

    pub fn msaa_depth_view(&self) -> Option<&GpuTextureView> {
        self.canvas.msaa_depth_view()
    }

    pub fn depth_view(&self) -> Option<&GpuTextureView> {
        self.canvas.depth_view()
    }

    pub fn grid_pipeline(&self) -> Result<&GpuRenderPipeline, ViewportError> {
        self.grid
            .pipeline()
            .map_err(|_| ViewportError::GridPipelineUnavailable)
    }

    pub fn grid_bind_group(&self) -> &GpuBindGroup {
        self.grid.bind_group()
    }

    pub fn set_grid_scale(&mut self, scale: f32) {
        self.grid.set_scale(scale);
    }

    pub fn write_uniform(
        &self,
        queue: &GpuQueue,
        inv_view_proj: &[f32; 16],
    ) -> Result<(), ViewportError> {
        self.grid
            .write_uniform(queue, inv_view_proj)
            .map_err(|error| ViewportError::Grid(js_error_message(error)))
    }

    pub fn render_outline(
        &mut self,
        device: &GpuDevice,
        queue: &GpuQueue,
        viewport_id: u32,
        swap_view: &GpuTextureView,

        transform_bind_group: &GpuBindGroup,
        transform_layout: &GpuBindGroupLayout,

        object_index: u32,
        selected_mesh_indices: &[usize],
        gpu_meshes: &[Option<GMesh>],

        outline_px: f32,
        outline_color: [f32; 4],
    ) -> Result<(), ViewportError> {
        let sample_count = self.canvas.sample_count();

        let depth_view = if sample_count > 1 {
            self.canvas
                .msaa_depth_view()
                .ok_or(ViewportError::DepthViewUnavailable)?
        } else {
            self.canvas
                .depth_view()
                .ok_or(ViewportError::DepthViewUnavailable)?
        };

        let camera_bind_group = self
            .camera
            .camera_bind_group()
            .map_err(|_| ViewportError::CameraBindGroupUnavailable)?;

        let camera_layout = self.camera.camera_layout();

        let swapchain_format = self
            .canvas
            .swapchain_format()
            .ok_or(ViewportError::SwapchainFormatUnavailable)?;

        self.outline.render_outline(
            device,
            queue,
            viewport_id,
            swap_view,
            depth_view,
            self.canvas.canvas_width(),
            self.canvas.canvas_height(),
            sample_count,
            swapchain_format,
            camera_bind_group,
            camera_layout,
            transform_bind_group,
            transform_layout,
            object_index,
            selected_mesh_indices,
            gpu_meshes,
            outline_px,
            outline_color,
        )?;

        Ok(())
    }
}
