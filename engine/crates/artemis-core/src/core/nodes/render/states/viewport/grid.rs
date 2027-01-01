use wasm_bindgen::JsValue;
use web_sys::{
    GpuBindGroup, GpuBindGroupDescriptor, GpuBindGroupEntry, GpuBindGroupLayout,
    GpuBindGroupLayoutDescriptor, GpuBindGroupLayoutEntry, GpuBuffer, GpuBufferBindingLayout,
    GpuBufferBindingType, GpuBufferDescriptor, GpuColorTargetState, GpuDevice, GpuFragmentState,
    GpuMultisampleState, GpuPipelineLayoutDescriptor, GpuPrimitiveState, GpuQueue,
    GpuRenderPipeline, GpuRenderPipelineDescriptor, GpuShaderModuleDescriptor, GpuTextureFormat,
    GpuVertexState, gpu_buffer_usage, gpu_shader_stage,
};

pub(in crate::core::nodes::render::states) struct GridState {
    layout: GpuBindGroupLayout,
    buffer: GpuBuffer,
    bind_group: GpuBindGroup,
    pipeline: Option<GpuRenderPipeline>,
    visible: bool,
    scale: f32,
}

impl GridState {
    pub(in crate::core::nodes::render::states) fn new(device: &GpuDevice) -> Result<Self, JsValue> {
        let layout = Self::make_layout(device)?;
        let buffer = device.create_buffer(&GpuBufferDescriptor::new(
            80,
            gpu_buffer_usage::UNIFORM | gpu_buffer_usage::COPY_DST,
        ))?;
        let bind_group = Self::make_bind_group(device, &layout, &buffer)?;
        Ok(Self {
            layout,
            buffer,
            bind_group,
            pipeline: None,
            visible: true,
            scale: 0.5,
        })
    }

    pub(in crate::core::nodes::render::states) fn set_scale(&mut self, scale: f32) {
        self.scale = scale.max(1e-4);
    }

    fn make_layout(device: &GpuDevice) -> Result<GpuBindGroupLayout, JsValue> {
        let entry =
            GpuBindGroupLayoutEntry::new(0, gpu_shader_stage::FRAGMENT | gpu_shader_stage::VERTEX);
        let bl = GpuBufferBindingLayout::new();
        bl.set_type(GpuBufferBindingType::Uniform);
        entry.set_buffer(&bl);

        let desc = GpuBindGroupLayoutDescriptor::new(&[entry]);
        desc.set_label("grid_layout");
        device.create_bind_group_layout(&desc)
    }

    fn make_bind_group(
        device: &GpuDevice,
        layout: &GpuBindGroupLayout,
        buffer: &GpuBuffer,
    ) -> Result<GpuBindGroup, JsValue> {
        let entry = GpuBindGroupEntry::new_with_gpu_buffer(0, buffer);
        let desc = GpuBindGroupDescriptor::new(&[entry], layout);
        desc.set_label("grid_bind_group");
        Ok(device.create_bind_group(&desc))
    }

    pub(in crate::core::nodes::render::states) fn rebuild_pipeline(
        &mut self,
        device: &GpuDevice,
        format: GpuTextureFormat,
        sample_count: u32,
    ) -> Result<(), JsValue> {
        let shader = device.create_shader_module(&GpuShaderModuleDescriptor::new(include_str!(
            "../../shaders/grid.wgsl"
        )));

        let vs = GpuVertexState::new(&shader);
        vs.set_entry_point("vs");

        let targets: [js_sys::JsOption<GpuColorTargetState>; 1] =
            [js_sys::JsOption::wrap(GpuColorTargetState::new(format))];
        let fs = GpuFragmentState::new(&shader, &targets);
        fs.set_entry_point("fs");

        let bgls: [js_sys::JsOption<GpuBindGroupLayout>; 1] =
            [js_sys::JsOption::wrap(self.layout.clone())];
        let pl = device.create_pipeline_layout(&GpuPipelineLayoutDescriptor::new(&bgls));

        let desc = GpuRenderPipelineDescriptor::new(&pl, &vs);
        desc.set_fragment(&fs);
        desc.set_primitive(&GpuPrimitiveState::new());

        if sample_count > 1 {
            let ms = GpuMultisampleState::new();
            ms.set_count(sample_count);
            desc.set_multisample(&ms);
        }

        self.pipeline = Some(device.create_render_pipeline(&desc)?);
        Ok(())
    }

    pub(in crate::core::nodes::render::states) fn pipeline(
        &self,
    ) -> Result<&GpuRenderPipeline, JsValue> {
        self.pipeline
            .as_ref()
            .ok_or_else(|| JsValue::from_str("grid pipeline not ready"))
    }

    pub(in crate::core::nodes::render::states) fn bind_group(&self) -> &GpuBindGroup {
        &self.bind_group
    }

    pub(in crate::core::nodes::render::states) fn set_visible(&mut self, visible: bool) {
        self.visible = visible;
    }

    pub(in crate::core::nodes::render::states) fn visible(&self) -> bool {
        self.visible
    }

    /// Call every frame with the current inverse(proj * view) and desired world-units-per-cell.
    pub(in crate::core::nodes::render::states) fn write_uniform(
        &self,
        queue: &GpuQueue,
        inv_view_proj: &[f32; 16],
    ) -> Result<(), JsValue> {
        let show_grid: u32 = if self.visible { 1 } else { 0 };

        let mut raw = [0u8; 80];
        for i in 0..16 {
            raw[i * 4..(i + 1) * 4].copy_from_slice(&inv_view_proj[i].to_ne_bytes());
        }
        raw[64..68].copy_from_slice(&show_grid.to_ne_bytes());
        raw[68..72].copy_from_slice(&self.scale.to_ne_bytes());
        raw[72..76].copy_from_slice(&0.02f32.to_ne_bytes()); // line_width
        raw[76..80].copy_from_slice(&0f32.to_ne_bytes()); // _pad

        queue.write_buffer_with_f64_and_u8_array(
            &self.buffer,
            0.0,
            &js_sys::Uint8Array::from(raw.as_slice()),
        )
    }
}
