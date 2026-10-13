use crate::core::nodes::render::states::utils::extent2d;
use js_sys::Array;
use wasm_bindgen::JsValue;
use web_sys::{
    GpuBindGroup, GpuBindGroupDescriptor, GpuBindGroupEntry, GpuBindGroupLayout,
    GpuBindGroupLayoutDescriptor, GpuBindGroupLayoutEntry, GpuBuffer, GpuBufferBinding,
    GpuBufferBindingLayout, GpuBufferBindingType, GpuBufferDescriptor, GpuCanvasContext, GpuDevice,
    GpuTexture, GpuTextureDescriptor, GpuTextureFormat, GpuTextureView, gpu_buffer_usage,
    gpu_shader_stage, gpu_texture_usage,
};

pub(super) struct CameraState {
    camera_layout: GpuBindGroupLayout,
    camera_buffer: GpuBuffer,
    camera_bind_group: Option<GpuBindGroup>,
}

pub(super) struct CanvasState {
    swapchain_format: Option<GpuTextureFormat>,
    canvas_context: Option<GpuCanvasContext>,
    canvas_width: u32,
    canvas_height: u32,

    depth_texture: Option<GpuTexture>,
    depth_view: Option<GpuTextureView>,

    msaa_color_texture: Option<GpuTexture>,
    msaa_color_view: Option<GpuTextureView>,
    msaa_depth_texture: Option<GpuTexture>,
    msaa_depth_view: Option<GpuTextureView>,

    sample_count: u32,
}

impl CameraState {
    pub(super) fn new(device: &GpuDevice) -> Result<Self, JsValue> {
        let camera_layout = Self::make_camera_layout(&device)?;
        let camera_buffer = device.create_buffer(&GpuBufferDescriptor::new(
            144.0,
            gpu_buffer_usage::UNIFORM | gpu_buffer_usage::COPY_DST,
        ))?;

        Ok(Self {
            camera_layout,
            camera_buffer,
            camera_bind_group: None,
        })
    }

    fn make_camera_layout(device: &GpuDevice) -> Result<GpuBindGroupLayout, JsValue> {
        let e =
            GpuBindGroupLayoutEntry::new(0, gpu_shader_stage::VERTEX | gpu_shader_stage::FRAGMENT);
        let bl = GpuBufferBindingLayout::new();
        bl.set_type(GpuBufferBindingType::Uniform);
        e.set_buffer(&bl);

        let entries = Array::new();
        entries.push(&e);

        let desc = GpuBindGroupLayoutDescriptor::new(&entries);
        desc.set_label("camera_layout");
        device.create_bind_group_layout(&desc)
    }

    pub(super) fn rebuild_bind_group(&mut self, device: &GpuDevice) -> Result<(), JsValue> {
        self.camera_bind_group = Some(self.make_camera_bind_group(device)?);
        Ok(())
    }

    pub(super) fn camera_bind_group(&self) -> Result<&GpuBindGroup, JsValue> {
        self.camera_bind_group
            .as_ref()
            .ok_or_else(|| JsValue::from_str("camera bind group missing"))
    }

    pub(super) fn make_camera_bind_group(
        &self,
        device: &GpuDevice,
    ) -> Result<GpuBindGroup, JsValue> {
        let entries = Array::new();
        entries.push(&GpuBindGroupEntry::new(
            0,
            &GpuBufferBinding::new(&self.camera_buffer),
        ));
        let desc = GpuBindGroupDescriptor::new(&entries, &self.camera_layout);
        desc.set_label("camera_bg");
        Ok(device.create_bind_group(&desc))
    }

    pub(super) fn camera_layout(&self) -> &GpuBindGroupLayout {
        &self.camera_layout
    }

    pub(super) fn camera_buffer(&self) -> &GpuBuffer {
        &self.camera_buffer
    }
}

impl CanvasState {
    pub fn new() -> Self {
        Self {
            canvas_context: None,
            swapchain_format: None,
            canvas_width: 0,
            canvas_height: 0,
            depth_texture: None,
            depth_view: None,
            msaa_color_texture: None,
            msaa_color_view: None,
            msaa_depth_texture: None,
            msaa_depth_view: None,
            sample_count: 4u32,
        }
    }

    fn recreate_canvas_targets(
        &mut self,
        device: &GpuDevice,
        width: u32,
        height: u32,
    ) -> Result<(), JsValue> {
        if width == 0 || height == 0 {
            return Ok(());
        }

        let depth_tex = device.create_texture(&{
            let d = GpuTextureDescriptor::new(
                GpuTextureFormat::Depth24plus,
                &JsValue::from(extent2d(width, height)),
                gpu_texture_usage::RENDER_ATTACHMENT,
            );
            d.set_label("depth_texture");
            d
        })?;
        self.depth_view = Some(depth_tex.create_view()?);
        self.depth_texture = Some(depth_tex);

        if self.sample_count > 1 {
            let format = self
                .swapchain_format
                .ok_or_else(|| JsValue::from_str("swapchain format not set"))?;

            let mcd = GpuTextureDescriptor::new(
                format,
                &JsValue::from(extent2d(width, height)),
                gpu_texture_usage::RENDER_ATTACHMENT,
            );
            mcd.set_sample_count(self.sample_count);
            mcd.set_label("msaa_color");

            let mc = device.create_texture(&mcd)?;
            self.msaa_color_view = Some(mc.create_view()?);
            self.msaa_color_texture = Some(mc);

            let mdd = GpuTextureDescriptor::new(
                GpuTextureFormat::Depth24plus,
                &JsValue::from(extent2d(width, height)),
                gpu_texture_usage::RENDER_ATTACHMENT,
            );
            mdd.set_sample_count(self.sample_count);
            mdd.set_label("msaa_depth");

            let md = device.create_texture(&mdd)?;
            self.msaa_depth_view = Some(md.create_view()?);
            self.msaa_depth_texture = Some(md);
        } else {
            self.msaa_color_texture = None;
            self.msaa_color_view = None;
            self.msaa_depth_texture = None;
            self.msaa_depth_view = None;
        }

        self.canvas_width = width;
        self.canvas_height = height;

        Ok(())
    }

    pub(super) fn set_canvas_context(
        &mut self,
        device: &GpuDevice,
        ctx: GpuCanvasContext,
        format: GpuTextureFormat,
        width: u32,
        height: u32,
    ) -> Result<(), JsValue> {
        self.canvas_context = Some(ctx);
        self.swapchain_format = Some(format);

        self.recreate_canvas_targets(device, width, height)?;

        Ok(())
    }

    pub(super) fn on_canvas_resize(
        &mut self,
        device: &GpuDevice,
        width: u32,
        height: u32,
    ) -> Result<(), JsValue> {
        self.recreate_canvas_targets(device, width, height)?;

        Ok(())
    }

    pub(super) fn canvas_width(&self) -> u32 {
        self.canvas_width
    }

    pub(super) fn canvas_height(&self) -> u32 {
        self.canvas_height
    }

    pub(super) fn canvas_context(&self) -> Option<&GpuCanvasContext> {
        self.canvas_context.as_ref()
    }

    pub(super) fn swapchain_format(&self) -> Option<&GpuTextureFormat> {
        self.swapchain_format.as_ref()
    }

    pub(super) fn sample_count(&self) -> u32 {
        self.sample_count
    }

    pub(super) fn msaa_color_view(&self) -> Option<&GpuTextureView> {
        self.msaa_color_view.as_ref()
    }

    pub(super) fn msaa_depth_view(&self) -> Option<&GpuTextureView> {
        self.msaa_depth_view.as_ref()
    }

    pub(super) fn depth_view(&self) -> Option<&GpuTextureView> {
        self.depth_view.as_ref()
    }
}
