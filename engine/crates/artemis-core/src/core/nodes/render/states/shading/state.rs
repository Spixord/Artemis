use crate::core::nodes::render::states::shading::error::ShadingError;
use crate::core::nodes::render::states::shading::materialx::state::MaterialXState;
use crate::core::nodes::render::states::utils::extent2d;
use crate::core::shading::shading::ShadingMode;
use js_sys::Uint8Array;
use std::collections::HashMap;
use web_sys::{
    GpuBindGroup, GpuBindGroupDescriptor, GpuBindGroupEntry, GpuBindGroupLayout,
    GpuBindGroupLayoutDescriptor, GpuBindGroupLayoutEntry, GpuDevice, GpuFilterMode,
    GpuMipmapFilterMode, GpuQueue, GpuRenderPipeline, GpuSampler, GpuSamplerBindingLayout,
    GpuSamplerBindingType, GpuSamplerDescriptor, GpuTexelCopyBufferLayout, GpuTexelCopyTextureInfo,
    GpuTexture, GpuTextureAspect, GpuTextureBindingLayout, GpuTextureDescriptor, GpuTextureFormat,
    GpuTextureSampleType, GpuTextureView, GpuTextureViewDescriptor, GpuTextureViewDimension,
    gpu_shader_stage, gpu_texture_usage,
};

pub struct ShadingState {
    // Future modes each get their own layout here.
    matcap_layout: Option<GpuBindGroupLayout>,
    matcap_bind_group: Option<GpuBindGroup>,
    matcap_texture: Option<GpuTexture>,
    matcap_view: Option<GpuTextureView>,
    matcap_sampler: Option<GpuSampler>,

    pub materialx: MaterialXState,

    active_mode: ShadingMode,
}

impl ShadingState {
    pub fn new() -> Self {
        Self {
            matcap_layout: None,
            matcap_bind_group: None,
            matcap_texture: None,
            matcap_view: None,
            matcap_sampler: None,
            materialx: MaterialXState::new(),
            active_mode: ShadingMode::default(),
        }
    }

    fn make_matcap_layout(device: &GpuDevice) -> Result<GpuBindGroupLayout, ShadingError> {
        let mut entries: Vec<GpuBindGroupLayoutEntry> = Vec::new();

        let et = GpuBindGroupLayoutEntry::new(0, gpu_shader_stage::FRAGMENT);
        let tl = GpuTextureBindingLayout::new();
        tl.set_sample_type(GpuTextureSampleType::Float);
        tl.set_view_dimension(GpuTextureViewDimension::N2d);
        et.set_texture(&tl);
        entries.push(et);

        let es = GpuBindGroupLayoutEntry::new(1, gpu_shader_stage::FRAGMENT);
        let sl = GpuSamplerBindingLayout::new();
        sl.set_type(GpuSamplerBindingType::Filtering);
        es.set_sampler(&sl);
        entries.push(es);

        let desc = GpuBindGroupLayoutDescriptor::new(&entries);
        desc.set_label("matcap_layout");
        let bind_group = device.create_bind_group_layout(&desc)?;

        Ok(bind_group)
    }

    fn make_matcap_bind_group(&self, device: &GpuDevice) -> Result<GpuBindGroup, ShadingError> {
        let view = self
            .matcap_view
            .as_ref()
            .ok_or(ShadingError::NotFound("matcap view".into()))?;

        let sampler = self
            .matcap_sampler
            .as_ref()
            .ok_or(ShadingError::NotFound("matcap sampler".into()))?;

        let layout = self
            .matcap_layout
            .as_ref()
            .ok_or(ShadingError::NotFound("matcap layout".into()))?;

        let mut entries: Vec<GpuBindGroupEntry> = Vec::new();
        entries.push(GpuBindGroupEntry::new_with_gpu_texture_view(0, view));
        entries.push(GpuBindGroupEntry::new(1, sampler));

        let desc = GpuBindGroupDescriptor::new(&entries, layout);
        desc.set_label("matcap_bg");
        Ok(device.create_bind_group(&desc))
    }

    /// Upload decoded RGBA matcap bytes. Rebuilds group(1) bind group.
    /// Must be called before switching to ShadingMode::Matcap.
    pub fn upload_matcap(
        &mut self,
        device: &GpuDevice,
        queue: &GpuQueue,
        render_pipelines: &mut HashMap<ShadingMode, GpuRenderPipeline>,
        rgba: &[u8],
        width: u32,
        height: u32,
    ) -> Result<(), ShadingError> {
        let td = GpuTextureDescriptor::new(
            GpuTextureFormat::Rgba8unorm,
            &[js_sys::Number::from(width), js_sys::Number::from(height)],
            gpu_texture_usage::TEXTURE_BINDING | gpu_texture_usage::COPY_DST,
        );
        td.set_label("matcap_texture");
        let texture = device.create_texture(&td)?;

        let dest = GpuTexelCopyTextureInfo::new(&texture);
        dest.set_aspect(GpuTextureAspect::All);

        let layout = GpuTexelCopyBufferLayout::new();
        layout.set_offset(0);
        layout.set_bytes_per_row(width * 4);
        layout.set_rows_per_image(height);

        queue.write_texture_with_u8_array_and_gpu_extent_3d_dict(
            &dest,
            &Uint8Array::from(rgba),
            &layout,
            &extent2d(width, height),
        )?;

        let vd = GpuTextureViewDescriptor::new();
        vd.set_format(GpuTextureFormat::Rgba8unorm);
        vd.set_dimension(GpuTextureViewDimension::N2d);

        let sd = GpuSamplerDescriptor::new();
        sd.set_mag_filter(GpuFilterMode::Linear);
        sd.set_min_filter(GpuFilterMode::Linear);
        sd.set_mipmap_filter(GpuMipmapFilterMode::Linear);

        self.matcap_view = Some(texture.create_view_with_descriptor(&vd)?);
        self.matcap_sampler = Some(device.create_sampler_with_descriptor(&sd));
        self.matcap_texture = Some(texture);

        if self.matcap_layout.is_none() {
            self.matcap_layout = Some(Self::make_matcap_layout(&device)?);
        }
        self.matcap_bind_group = Some(self.make_matcap_bind_group(&device)?);
        render_pipelines.remove(&ShadingMode::Matcap);
        Ok(())
    }

    pub fn matcap_bind_group(&self) -> Result<&GpuBindGroup, ShadingError> {
        self.matcap_bind_group
            .as_ref()
            .ok_or_else(|| ShadingError::NotFound("matcap bind group".into()))
    }

    pub fn matcap_layout(&self) -> Result<&GpuBindGroupLayout, ShadingError> {
        self.matcap_layout
            .as_ref()
            .ok_or_else(|| ShadingError::NotFound("matcap layout".into()))
    }

    /// Switch shading mode at runtime. Compiles the pipeline on first use.
    pub fn set_shading_mode(&mut self, mode: ShadingMode) {
        self.active_mode = mode;
    }

    pub fn active_mode(&self) -> ShadingMode {
        self.active_mode
    }
}
