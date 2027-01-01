use crate::core::nodes::render::states::utils::{extent2d, make_materialx_vertex_buffer_layouts};

use js_sys::Uint8Array;
use std::collections::hash_map::DefaultHasher;
use std::collections::{HashMap, HashSet};
use std::hash::{Hash, Hasher};
use wasm_bindgen::JsValue;
use web_sys::{
    GpuBindGroup, GpuBindGroupDescriptor, GpuBindGroupEntry, GpuBindGroupLayout,
    GpuBindGroupLayoutDescriptor, GpuBindGroupLayoutEntry, GpuBuffer, GpuBufferBindingLayout,
    GpuBufferBindingType, GpuBufferDescriptor, GpuColorTargetState, GpuCompareFunction,
    GpuDepthStencilState, GpuDevice, GpuFragmentState, GpuMultisampleState,
    GpuPipelineLayoutDescriptor, GpuPrimitiveState, GpuQueue, GpuRenderPassEncoder,
    GpuRenderPipeline, GpuRenderPipelineDescriptor, GpuSampler, GpuSamplerBindingLayout,
    GpuSamplerBindingType, GpuSamplerDescriptor, GpuShaderModule, GpuShaderModuleDescriptor,
    GpuTexture, GpuTextureAspect, GpuTextureBindingLayout, GpuTextureDescriptor, GpuTextureFormat,
    GpuTextureSampleType, GpuTextureView, GpuTextureViewDescriptor, GpuTextureViewDimension,
    GpuVertexState, gpu_buffer_usage, gpu_shader_stage, gpu_texture_usage,
};

use crate::core::nodes::render::states::shading::materialx::error::MaterialXError;
use crate::core::nodes::render::states::shading::materialx::error::MaterialXError::ManifestInvalid;
use crate::core::shading::wgsl::assemble_materialx_shader;
use serde::Deserialize;

const MATERIAL_PARAMS_KEY: &str = "__material_params";

#[derive(Debug, Clone, Deserialize)]
pub struct MaterialXEntryPoints {
    pub pixel: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct MaterialXBinding {
    pub stage: String,
    pub group: u32,
    pub binding: u32,
    pub name: String,

    #[serde(rename = "type")]
    pub ty: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct MaterialXManifest {
    pub entry: MaterialXEntryPoints,

    #[serde(default)]
    pub bindings: Vec<MaterialXBinding>,
}

impl MaterialXManifest {
    pub fn pixel_bindings(&self) -> impl Iterator<Item = &MaterialXBinding> {
        self.bindings.iter().filter(|binding| {
            binding.group == 0 && matches!(binding.stage.as_str(), "pixel" | "fragment")
        })
    }
}
#[derive(Debug, Clone)]
pub enum MaterialXResource {
    Buffer {
        buffer: GpuBuffer,
        size: u32,
    },

    Texture {
        texture: GpuTexture,
        view: GpuTextureView,
    },

    Sampler {
        sampler: GpuSampler,
    },
}

#[derive(Debug, Clone, Copy)]
enum MaterialValueType {
    F32,
    I32,
    U32,
    Vec2F,
    Vec3F,
    Vec4F,
    Mat2F,
    Mat3F,
    Mat4F,
}

impl MaterialValueType {
    fn from_wgsl(ty: &str) -> Result<Self, MaterialXError> {
        match ty.replace(' ', "").as_str() {
            "f32" => Ok(Self::F32),
            "i32" => Ok(Self::I32),
            "u32" => Ok(Self::U32),

            "vec2<f32>" | "vec2f" => Ok(Self::Vec2F),
            "vec3<f32>" | "vec3f" => Ok(Self::Vec3F),
            "vec4<f32>" | "vec4f" => Ok(Self::Vec4F),

            "mat2x2<f32>" | "mat2x2f" => Ok(Self::Mat2F),
            "mat3x3<f32>" | "mat3x3f" => Ok(Self::Mat3F),
            "mat4x4<f32>" | "mat4x4f" => Ok(Self::Mat4F),

            other => Err(MaterialXError::UnsupportedParameter(other.to_string())),
        }
    }

    fn wgsl(self) -> &'static str {
        match self {
            Self::F32 => "f32",
            Self::I32 => "i32",
            Self::U32 => "u32",
            Self::Vec2F => "vec2f",
            Self::Vec3F => "vec3f",
            Self::Vec4F => "vec4f",
            Self::Mat2F => "mat2x2f",
            Self::Mat3F => "mat3x3f",
            Self::Mat4F => "mat4x4f",
        }
    }

    fn align_size(self) -> (u32, u32) {
        match self {
            Self::F32 | Self::I32 | Self::U32 => (4, 4),

            Self::Vec2F => (8, 8),

            // WGSL: vec3 has 16-byte alignment but 12-byte size.
            Self::Vec3F => (16, 12),

            Self::Vec4F => (16, 16),

            // Matrices are arrays of column vectors.
            Self::Mat2F => (8, 16),
            Self::Mat3F => (16, 48),
            Self::Mat4F => (16, 64),
        }
    }
}

#[derive(Debug, Clone)]
struct MaterialField {
    name: String,
    ty: MaterialValueType,
    offset: u32,
    size: u32,
}

#[derive(Debug, Clone, Default)]
pub struct MaterialParamsLayout {
    fields: Vec<MaterialField>,
    pub size: u32,
}

impl MaterialParamsLayout {
    fn build(manifest: &MaterialXManifest) -> Result<Self, MaterialXError> {
        let mut params = manifest
            .pixel_bindings()
            .filter(|binding| is_material_param(binding))
            .collect::<Vec<_>>();

        params.sort_by_key(|binding| binding.binding);

        let mut fields = Vec::with_capacity(params.len());
        let mut offset = 0u32;
        let mut struct_align = 1u32;

        let mut names = HashSet::new();
        let mut bindings = HashSet::new();

        for binding in params {
            if !names.insert(binding.name.clone()) {
                return Err(MaterialXError::DuplicateParameter(binding.name.clone()));
            }

            if !bindings.insert(binding.binding) {
                return Err(MaterialXError::DuplicateBinding(
                    binding.binding.to_string(),
                ));
            }

            let ty = MaterialValueType::from_wgsl(&binding.ty)?;
            let (align, size) = ty.align_size();

            offset = align_up(offset, align);

            fields.push(MaterialField {
                name: binding.name.clone(),
                ty,
                offset,
                size,
            });

            offset += size;
            struct_align = struct_align.max(align);
        }

        let size = align_up(offset, struct_align);

        Ok(Self { fields, size })
    }

    fn is_empty(&self) -> bool {
        self.fields.is_empty()
    }

    fn field(&self, name: &str) -> Option<&MaterialField> {
        self.fields.iter().find(|field| field.name == name)
    }

    fn fields(&self) -> &[MaterialField] {
        &self.fields
    }

    fn wgsl_struct(&self, struct_name: &str) -> String {
        let mut out = String::new();

        out.push_str(&format!("struct {} {{\n", struct_name));

        for field in &self.fields {
            out.push_str(&format!("    {}: {},\n", field.name, field.ty.wgsl()));
        }

        out.push_str("};\n");
        out
    }
}

#[derive(Debug, Clone, Copy)]
enum ResourceKind {
    Uniform { size: u32 },
    ReadOnlyStorage { size: u32 },
    Texture2D,
    FilteringSampler,
}

fn resource_kind(ty: &str) -> Result<ResourceKind, MaterialXError> {
    let normalized = ty.replace(' ', "");

    if normalized == "sampler" {
        return Ok(ResourceKind::FilteringSampler);
    }

    if normalized.starts_with("texture_") {
        return Ok(ResourceKind::Texture2D);
    }

    if normalized.starts_with("array<") {
        let size = storage_size_for_type(&normalized)?;
        return Ok(ResourceKind::ReadOnlyStorage { size });
    }

    if normalized == "bool" {
        // Host-side uniform buffers are padded to WebGPU's practical minimum
        // buffer size. Material bool parameters are rejected separately.
        return Ok(ResourceKind::Uniform { size: 16 });
    }

    let value_ty = MaterialValueType::from_wgsl(&normalized)?;
    let (_, value_size) = value_ty.align_size();

    Ok(ResourceKind::Uniform {
        size: value_size.max(16),
    })
}

fn storage_size_for_type(ty: &str) -> Result<u32, MaterialXError> {
    if ty.contains("LightData") {
        // Must match the engine's LightData ABI.
        return Ok(16 * 16 * 64);
    }

    Err(ManifestInvalid(format!(
        "unsupported storage resource type '{}': no engine ABI size is defined",
        ty
    )))
}

fn is_material_param(binding: &MaterialXBinding) -> bool {
    matches!(resource_kind(&binding.ty), Ok(ResourceKind::Uniform { .. }))
        && !binding.name.starts_with("u_")
}

fn align_up(value: u32, align: u32) -> u32 {
    debug_assert!(align.is_power_of_two());
    (value + align - 1) & !(align - 1)
}

fn strip_material_uniform_lines(wgsl: &str, layout: &MaterialParamsLayout) -> String {
    let names = layout
        .fields()
        .iter()
        .map(|field| field.name.as_str())
        .collect::<HashSet<_>>();

    wgsl.lines()
        .filter(|line| {
            let trimmed = line.trim_start();

            if !trimmed.starts_with("@group(") || !trimmed.contains("var<uniform>") {
                return true;
            }

            let Some(after_uniform) = trimmed.split("var<uniform>").nth(1) else {
                return true;
            };

            let Some(name) = after_uniform.split(':').next() else {
                return true;
            };

            !names.contains(name.trim())
        })
        .collect::<Vec<_>>()
        .join("\n")
}

fn inject_material_params_resource(
    wgsl: &str,
    layout: &MaterialParamsLayout,
    binding: u32,
) -> String {
    if layout.is_empty() {
        return wgsl.to_owned();
    }

    let mut prelude = layout.wgsl_struct("MaterialParams");

    prelude.push_str(&format!(
        "@group(0) @binding({}) var<uniform> materialParams: MaterialParams;\n",
        binding
    ));

    format!("{prelude}\n{wgsl}")
}

fn inject_material_param_aliases(
    wgsl: &str,
    layout: &MaterialParamsLayout,
    entry_point: &str,
) -> Result<String, MaterialXError> {
    if layout.is_empty() {
        return Ok(wgsl.to_owned());
    }

    let signature = format!("fn {}(", entry_point);

    let fn_start = wgsl.find(&signature).ok_or_else(|| {
        MaterialXError::WGSLInvalid(format!(
            "fragment entry point '{}' was not found in generated WGSL",
            entry_point
        ))
    })?;

    let open_brace_rel = wgsl[fn_start..].find('{').ok_or_else(|| {
        MaterialXError::WGSLInvalid(format!(
            "fragment entry point '{}' has no function body",
            entry_point
        ))
    })?;

    let insert_at = fn_start + open_brace_rel + 1;

    let mut aliases = String::new();
    aliases.push_str("\n    // Artemis packed material parameters\n");

    for field in layout.fields() {
        aliases.push_str(&format!(
            "    let {} = materialParams.{};\n",
            field.name, field.name
        ));
    }

    let mut out = String::with_capacity(wgsl.len() + aliases.len());

    out.push_str(&wgsl[..insert_at]);
    out.push_str(&aliases);
    out.push_str(&wgsl[insert_at..]);

    Ok(out)
}

fn strip_generated_vertex_data(wgsl: &str) -> Result<String, MaterialXError> {
    let Some(start) = wgsl.find("struct VertexData") else {
        return Ok(wgsl.to_owned());
    };

    let open_rel = wgsl[start..].find('{').ok_or(MaterialXError::WGSLInvalid(
        "generated VertexData declaration has no opening brace".into(),
    ))?;

    let open = start + open_rel;

    let mut depth = 0usize;
    let mut close = None;

    for (offset, ch) in wgsl[open..].char_indices() {
        match ch {
            '{' => depth += 1,

            '}' => {
                if depth == 0 {
                    return Err(MaterialXError::WGSLInvalid(
                        "Malformed VertexData declaration".into(),
                    ));
                }

                depth -= 1;

                if depth == 0 {
                    close = Some(open + offset + 1);
                    break;
                }
            }

            _ => {}
        }
    }

    let close = close.ok_or(MaterialXError::WGSLInvalid(
        "generated VertexData declaration is unterminated".into(),
    ))?;

    let mut out = String::with_capacity(wgsl.len());
    out.push_str(&wgsl[..start]);
    out.push_str(&wgsl[close..]);

    Ok(out)
}

fn prepare_materialx_fragment_wgsl(
    fragment_wgsl: &str,
    layout: &MaterialParamsLayout,
    material_binding: Option<u32>,
    fragment_entry: &str,
) -> Result<String, MaterialXError> {
    // Artemis owns the vertex stage and VertexData ABI.
    let wgsl = strip_generated_vertex_data(fragment_wgsl)?;

    if layout.is_empty() {
        return Ok(wgsl);
    }

    let binding = material_binding.ok_or(MaterialXError::InvalidLayout(
        "material layout is non-empty but no material binding exists".into(),
    ))?;

    let stripped = strip_material_uniform_lines(&wgsl, layout);
    let with_resource = inject_material_params_resource(&stripped, layout, binding);

    inject_material_param_aliases(&with_resource, layout, fragment_entry)
}

pub struct MaterialXProgram {
    pub manifest: MaterialXManifest,
    pub shader_module: GpuShaderModule,
    pub fragment_entry: String,

    pub material_layout: MaterialParamsLayout,
    pub material_binding: Option<u32>,

    pub bind_group_layout: GpuBindGroupLayout,

    // Pipelines depend on the program, not on material values.
    // One entry per viewport is sufficient for the current viewport ABI.
    pipelines: HashMap<u32, GpuRenderPipeline>,
}

pub struct MaterialXInstance {
    pub program_hash: u64,
    pub resources: HashMap<String, MaterialXResource>,
    pub bind_group: GpuBindGroup,
}

#[derive(Default)]
pub struct MaterialXState {
    programs: HashMap<u64, MaterialXProgram>,
    materials: HashMap<u32, MaterialXInstance>,
}

impl MaterialXState {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn upload_material_shader(
        &mut self,
        device: &GpuDevice,
        material_id: u32,
        fragment_wgsl: &str,
        manifest_json: &str,
    ) -> Result<(), MaterialXError> {
        if fragment_wgsl.trim().is_empty() {
            return Err(MaterialXError::WGSLInvalid("fragment WGSL is empty".into()));
        }

        let manifest: MaterialXManifest = serde_json::from_str(manifest_json)
            .map_err(|error| ManifestInvalid(error.to_string()))?;

        self.validate_manifest(&manifest)?;

        let shader_hash = hash_program(fragment_wgsl, manifest_json);

        if !self.programs.contains_key(&shader_hash) {
            let material_layout = MaterialParamsLayout::build(&manifest)?;

            let material_binding = manifest
                .pixel_bindings()
                .filter(|binding| is_material_param(binding))
                .map(|binding| binding.binding)
                .min();

            let prepared_fragment_wgsl = prepare_materialx_fragment_wgsl(
                fragment_wgsl,
                &material_layout,
                material_binding,
                &manifest.entry.pixel,
            )?;

            let shader_source = assemble_materialx_shader(&prepared_fragment_wgsl);

            let module_desc = GpuShaderModuleDescriptor::new(&shader_source);

            module_desc.set_label("materialx_shader");

            let shader_module = device.create_shader_module(&module_desc);

            let bind_group_layout = create_material_bind_group_layout(
                device,
                &manifest,
                material_binding,
                &material_layout,
            )?;

            self.programs.insert(
                shader_hash,
                MaterialXProgram {
                    manifest: manifest.clone(),
                    shader_module,
                    fragment_entry: manifest.entry.pixel.clone(),
                    material_layout,
                    material_binding,
                    bind_group_layout,
                    pipelines: HashMap::new(),
                },
            );
        }

        let program = self
            .programs
            .get(&shader_hash)
            .ok_or(MaterialXError::ProgramMissing)?;

        let mut resources = HashMap::new();

        create_resources(
            device,
            &program.manifest,
            &program.material_layout,
            &mut resources,
        )?;

        let bind_group = create_material_bind_group(device, program, &resources)?;

        let instance = MaterialXInstance {
            program_hash: shader_hash,
            resources,
            bind_group,
        };

        self.materials.insert(material_id, instance);

        Ok(())
    }

    fn validate_manifest(&self, manifest: &MaterialXManifest) -> Result<(), MaterialXError> {
        if manifest.entry.pixel.trim().is_empty() {
            return Err(ManifestInvalid(
                "manifest has an empty fragment entry point".into(),
            ));
        }

        let mut bindings = HashSet::new();

        for binding in manifest.pixel_bindings() {
            if !bindings.insert(binding.binding) {
                return Err(ManifestInvalid(format!(
                    "Duplicate group-0 binding {}",
                    binding.binding
                )));
            }

            resource_kind(&binding.ty)?;
        }

        for binding in &manifest.bindings {
            if matches!(binding.stage.as_str(), "pixel" | "fragment") && binding.group != 0 {
                return Err(MaterialXError::InvalidBindingGroup(format!(
                    "fragment binding '{}' uses unsupported group {}",
                    binding.name, binding.group
                )));
            }
        }

        Ok(())
    }

    fn write_material_field(
        &self,
        queue: &GpuQueue,
        material_id: u32,
        name: &str,
        bytes: &[u8],
    ) -> Result<(), MaterialXError> {
        let material = self.get_material(material_id)?;

        let program = self
            .programs
            .get(&material.program_hash)
            .ok_or(MaterialXError::ProgramMissing)?;

        let field = program
            .material_layout
            .field(name)
            .ok_or(MaterialXError::NotFound {
                r#type: "parameter".to_string(),
                name: name.to_string(),
            })?;

        if bytes.len() as u32 != field.size {
            return Err(MaterialXError::ParameterSizeMismatch {
                name: name.to_string(),
                expected: field.size as usize,
                actual: bytes.len(),
            });
        }

        let resource =
            material
                .resources
                .get(MATERIAL_PARAMS_KEY)
                .ok_or(MaterialXError::NotFound {
                    r#type: "buffer".to_string(),
                    name: MATERIAL_PARAMS_KEY.to_string(),
                })?;

        let MaterialXResource::Buffer { buffer, .. } = resource else {
            return Err(MaterialXError::ResourceTypeMismatch {
                name: MATERIAL_PARAMS_KEY.to_string(),
                expected: "buffer",
            });
        };

        queue.write_buffer_with_u32_and_u8_array(buffer, field.offset, &Uint8Array::from(bytes))?;

        Ok(())
    }

    pub fn update_uniform_f32(
        &self,
        queue: &GpuQueue,
        material_id: u32,
        name: &str,
        value: f32,
    ) -> Result<(), MaterialXError> {
        self.write_material_field(queue, material_id, name, &value.to_ne_bytes())
    }

    pub fn update_uniform_i32(
        &self,
        queue: &GpuQueue,
        material_id: u32,
        name: &str,
        value: i32,
    ) -> Result<(), MaterialXError> {
        self.write_material_field(queue, material_id, name, &value.to_ne_bytes())
    }

    pub fn update_uniform_u32(
        &self,
        queue: &GpuQueue,
        material_id: u32,
        name: &str,
        value: u32,
    ) -> Result<(), MaterialXError> {
        self.write_material_field(queue, material_id, name, &value.to_ne_bytes())
    }

    pub fn update_uniform_vec3(
        &self,
        queue: &GpuQueue,
        material_id: u32,
        name: &str,
        value: [f32; 3],
    ) -> Result<(), MaterialXError> {
        self.write_material_field(
            queue,
            material_id,
            name,
            bytemuck::cast_slice::<f32, u8>(&value),
        )
    }

    pub fn update_uniform_mat4(
        &self,
        queue: &GpuQueue,
        material_id: u32,
        name: &str,
        value: [f32; 16],
    ) -> Result<(), MaterialXError> {
        self.write_material_field(
            queue,
            material_id,
            name,
            bytemuck::cast_slice::<f32, u8>(&value),
        )
    }

    pub fn update_uniform_bytes(
        &self,
        queue: &GpuQueue,
        material_id: u32,
        name: &str,
        bytes: &[u8],
    ) -> Result<(), MaterialXError> {
        self.write_material_field(queue, material_id, name, bytes)
    }

    pub fn update_texture_rgba8(
        &mut self,
        device: &GpuDevice,
        queue: &GpuQueue,
        material_id: u32,
        name: &str,
        rgba: &[u8],
        width: u32,
        height: u32,
    ) -> Result<(), MaterialXError> {
        self.update_texture(
            device,
            queue,
            material_id,
            name,
            rgba,
            width,
            height,
            GpuTextureFormat::Rgba8unorm,
            4,
        )
    }

    pub fn update_texture_rgba16f(
        &mut self,
        device: &GpuDevice,
        queue: &GpuQueue,
        material_id: u32,
        name: &str,
        rgba16f: &[u8],
        width: u32,
        height: u32,
    ) -> Result<(), MaterialXError> {
        self.update_texture(
            device,
            queue,
            material_id,
            name,
            rgba16f,
            width,
            height,
            GpuTextureFormat::Rgba16float,
            8,
        )
    }

    fn update_texture(
        &mut self,
        device: &GpuDevice,
        queue: &GpuQueue,
        material_id: u32,
        name: &str,
        bytes: &[u8],
        width: u32,
        height: u32,
        format: GpuTextureFormat,
        bytes_per_pixel: u32,
    ) -> Result<(), MaterialXError> {
        if width == 0 || height == 0 {
            return Err(MaterialXError::NotFound {
                r#type: "texture".to_string(),
                name: "dimensions".to_string(),
            });
        }

        let expected_size = width as usize * height as usize * bytes_per_pixel as usize;

        if bytes.len() < expected_size {
            return Err(MaterialXError::TextureDimensionMismatch {
                expected: expected_size,
                actual: bytes.len(),
            });
        }

        let program_hash = self.get_material(material_id)?.program_hash;

        let new_texture = {
            let texture_desc = GpuTextureDescriptor::new(
                format,
                &[js_sys::Number::from(width), js_sys::Number::from(height)],
                gpu_texture_usage::TEXTURE_BINDING | gpu_texture_usage::COPY_DST,
            );

            texture_desc.set_label(&format!("materialx_texture_{}", name));

            let texture = device.create_texture(&texture_desc)?;

            let destination = web_sys::GpuTexelCopyTextureInfo::new(&texture);

            destination.set_aspect(GpuTextureAspect::All);

            let layout = web_sys::GpuTexelCopyBufferLayout::new();

            layout.set_offset(0);
            layout.set_bytes_per_row(width * bytes_per_pixel);
            layout.set_rows_per_image(height);

            queue.write_texture_with_u8_array_and_gpu_extent_3d_dict(
                &destination,
                &Uint8Array::from(&bytes[..expected_size]),
                &layout,
                &extent2d(width, height),
            )?;

            texture
        };

        let view_desc = GpuTextureViewDescriptor::new();
        view_desc.set_format(format);
        view_desc.set_dimension(GpuTextureViewDimension::N2d);

        let new_view = new_texture.create_view_with_descriptor(&view_desc)?;

        {
            let material = self.get_material_mut(material_id)?;

            let resource = material
                .resources
                .get_mut(name)
                .ok_or(MaterialXError::NotFound {
                    r#type: "texture".to_string(),
                    name: name.to_string(),
                })?;

            let MaterialXResource::Texture { texture, view } = resource else {
                return Err(MaterialXError::ResourceTypeMismatch {
                    name: name.to_string(),
                    expected: "texture",
                });
            };

            *texture = new_texture;
            *view = new_view;
        }

        let program = self
            .programs
            .get(&program_hash)
            .ok_or(MaterialXError::ProgramMissing)?;

        let material = self
            .materials
            .get_mut(&material_id)
            .ok_or(MaterialXError::NotFound {
                r#type: "material".to_string(),
                name: material_id.to_string(),
            })?;

        material.bind_group = create_material_bind_group(device, program, &material.resources)?;

        Ok(())
    }

    pub fn update_light_data(
        &mut self,
        queue: &GpuQueue,
        material_id: u32,
        light_data: &[u8],
    ) -> Result<(), MaterialXError> {
        let material = self.get_material_mut(material_id)?;

        let resource =
            material
                .resources
                .get_mut("u_lightData")
                .ok_or(MaterialXError::NotFound {
                    r#type: "resource".to_string(),
                    name: "u_lightData".to_string(),
                })?;

        let MaterialXResource::Buffer { buffer, size } = resource else {
            return Err(MaterialXError::ResourceTypeMismatch {
                name: "u_lightData".to_string(),
                expected: "buffer",
            });
        };

        if light_data.len() as u32 > *size {
            return Err(MaterialXError::BufferWriteOutOfBounds {
                name: "u_lightData".to_string(),
                buffer_size: *size as usize,
                write_size: light_data.len(),
            });
        }

        queue.write_buffer_with_u32_and_u8_array(buffer, 0, &Uint8Array::from(light_data))?;

        Ok(())
    }

    pub fn update_light_count(
        &self,
        queue: &GpuQueue,
        material_id: u32,
        count: i32,
    ) -> Result<(), MaterialXError> {
        self.write_named_uniform(
            queue,
            material_id,
            "u_numActiveLightSources",
            &count.to_ne_bytes(),
        )
    }

    pub fn update_env_matrix(
        &self,
        queue: &GpuQueue,
        material_id: u32,
        matrix: [f32; 16],
    ) -> Result<(), MaterialXError> {
        self.write_named_uniform(
            queue,
            material_id,
            "u_envMatrix",
            bytemuck::cast_slice::<f32, u8>(&matrix),
        )
    }

    pub fn update_env_light_intensity(
        &self,
        queue: &GpuQueue,
        material_id: u32,
        intensity: f32,
    ) -> Result<(), MaterialXError> {
        self.write_named_uniform(
            queue,
            material_id,
            "u_envLightIntensity",
            &intensity.to_ne_bytes(),
        )
    }

    pub fn update_env_radiance_mips(
        &self,
        queue: &GpuQueue,
        material_id: u32,
        mips: i32,
    ) -> Result<(), MaterialXError> {
        self.write_named_uniform(queue, material_id, "u_envRadianceMips", &mips.to_ne_bytes())
    }

    pub fn update_env_radiance_samples(
        &self,
        queue: &GpuQueue,
        material_id: u32,
        samples: i32,
    ) -> Result<(), MaterialXError> {
        self.write_named_uniform(
            queue,
            material_id,
            "u_envRadianceSamples",
            &samples.to_ne_bytes(),
        )
    }

    pub fn update_refraction_two_sided(
        &self,
        queue: &GpuQueue,
        material_id: u32,
        value: u32,
    ) -> Result<(), MaterialXError> {
        self.write_named_uniform(
            queue,
            material_id,
            "u_refractionTwoSided",
            &value.to_ne_bytes(),
        )
    }

    pub fn update_view_position(
        &self,
        queue: &GpuQueue,
        material_id: u32,
        position: [f32; 3],
    ) -> Result<(), MaterialXError> {
        self.write_named_uniform(
            queue,
            material_id,
            "u_viewPosition",
            bytemuck::cast_slice::<f32, u8>(&position),
        )
    }

    fn write_named_uniform(
        &self,
        queue: &GpuQueue,
        material_id: u32,
        name: &str,
        bytes: &[u8],
    ) -> Result<(), MaterialXError> {
        let material = self.get_material(material_id)?;

        let resource = material
            .resources
            .get(name)
            .ok_or(MaterialXError::NotFound {
                r#type: "host uniform".to_string(),
                name: name.to_string(),
            })?;

        let MaterialXResource::Buffer { buffer, size } = resource else {
            return Err(MaterialXError::ResourceTypeMismatch {
                name: name.to_string(),
                expected: "buffer",
            });
        };

        if bytes.len() as u32 > *size {
            return Err(MaterialXError::BufferWriteOutOfBounds {
                name: name.to_string(),
                buffer_size: *size as usize,
                write_size: bytes.len(),
            });
        }

        queue.write_buffer_with_u32_and_u8_array(buffer, 0, &Uint8Array::from(bytes))?;

        Ok(())
    }

    pub fn pipeline_for(
        &mut self,
        device: &GpuDevice,
        viewport_id: u32,
        viewport_format: GpuTextureFormat,
        sample_count: u32,
        material_id: u32,
        camera_layout: &GpuBindGroupLayout,
        object_layout: &GpuBindGroupLayout,
        transform_layout: &GpuBindGroupLayout,
    ) -> Result<GpuRenderPipeline, MaterialXError> {
        let program_hash = self.get_material(material_id)?.program_hash;

        {
            let program = self
                .programs
                .get(&program_hash)
                .ok_or(MaterialXError::ProgramMissing)?;

            if let Some(pipeline) = program.pipelines.get(&viewport_id) {
                return Ok(pipeline.clone());
            }
        }

        let (shader_module, fragment_entry, material_layout) = {
            let program = self
                .programs
                .get(&program_hash)
                .ok_or(MaterialXError::ProgramMissing)?;

            (
                program.shader_module.clone(),
                program.fragment_entry.clone(),
                program.bind_group_layout.clone(),
            )
        };

        let pipeline_layouts: [js_sys::JsOption<GpuBindGroupLayout>; 4] = [
            js_sys::JsOption::wrap(material_layout.clone()),
            js_sys::JsOption::wrap((*camera_layout).clone()),
            js_sys::JsOption::wrap((*object_layout).clone()),
            js_sys::JsOption::wrap((*transform_layout).clone()),
        ];

        let pipeline_layout =
            device.create_pipeline_layout(&GpuPipelineLayoutDescriptor::new(&pipeline_layouts));

        let vs = GpuVertexState::new(&shader_module);
        vs.set_entry_point("vertexMain");
        vs.set_buffers(&make_materialx_vertex_buffer_layouts());

        let targets: [js_sys::JsOption<GpuColorTargetState>; 1] = [js_sys::JsOption::wrap(
            GpuColorTargetState::new(viewport_format),
        )];

        let fs = GpuFragmentState::new(&shader_module, &targets);
        fs.set_entry_point(&fragment_entry);

        let depth = GpuDepthStencilState::new(GpuTextureFormat::Depth24plus);

        depth.set_depth_write_enabled(true);
        depth.set_depth_compare(GpuCompareFunction::Less);

        let multisample = GpuMultisampleState::new();
        multisample.set_count(sample_count);

        let descriptor = GpuRenderPipelineDescriptor::new(&pipeline_layout, &vs);

        descriptor.set_multisample(&multisample);
        descriptor.set_fragment(&fs);
        descriptor.set_primitive(&GpuPrimitiveState::new());
        descriptor.set_depth_stencil(&depth);

        descriptor.set_label(&format!("materialx_pipeline_program_{}", program_hash));

        let pipeline = device.create_render_pipeline(&descriptor)?;

        let program = self
            .programs
            .get_mut(&program_hash)
            .ok_or(MaterialXError::ProgramMissing)?;

        program.pipelines.insert(viewport_id, pipeline.clone());

        Ok(pipeline)
    }

    pub fn bind_material(
        &self,
        pass: &GpuRenderPassEncoder,
        material_id: u32,
    ) -> Result<(), MaterialXError> {
        let material = self.get_material(material_id)?;

        pass.set_bind_group(0, Some(&material.bind_group));

        Ok(())
    }

    fn get_material(&self, material_id: u32) -> Result<&MaterialXInstance, MaterialXError> {
        self.materials
            .get(&material_id)
            .ok_or(MaterialXError::NotFound {
                r#type: "material".to_string(),
                name: material_id.to_string(),
            })
    }

    fn get_material_mut(
        &mut self,
        material_id: u32,
    ) -> Result<&mut MaterialXInstance, MaterialXError> {
        self.materials
            .get_mut(&material_id)
            .ok_or(MaterialXError::NotFound {
                r#type: "material".to_string(),
                name: material_id.to_string(),
            })
    }

    pub(crate) fn collect_debug_targets(
        &self,
        material_id: u32,
    ) -> Result<Vec<DebugTarget>, MaterialXError> {
        let material = self.get_material(material_id)?;

        let program = self
            .programs
            .get(&material.program_hash)
            .ok_or(MaterialXError::ProgramMissing)?;

        let mut targets = Vec::new();

        if !program.material_layout.is_empty() {
            if let Some(MaterialXResource::Buffer { buffer, size }) =
                material.resources.get(MATERIAL_PARAMS_KEY)
            {
                let fields = program
                    .material_layout
                    .fields()
                    .iter()
                    .map(|field| (field.name.clone(), field.ty, field.offset))
                    .collect();

                targets.push(DebugTarget {
                    label: "materialParams".to_string(),
                    buffer: buffer.clone(),
                    size: *size,
                    payload: DebugPayload::Fields(fields),
                });
            }
        }

        for binding in program.manifest.pixel_bindings() {
            if is_material_param(binding) {
                continue;
            }

            let Some(MaterialXResource::Buffer { buffer, size }) =
                material.resources.get(&binding.name)
            else {
                continue;
            };

            let payload = if binding.ty.contains("LightData") {
                DebugPayload::LightArray
            } else {
                let ty = if binding.ty == "bool" {
                    None
                } else {
                    MaterialValueType::from_wgsl(&binding.ty).ok()
                };

                match ty {
                    Some(ty) => DebugPayload::Fields(vec![(binding.name.clone(), ty, 0)]),

                    None => continue,
                }
            };

            targets.push(DebugTarget {
                label: binding.name.clone(),
                buffer: buffer.clone(),
                size: *size,
                payload,
            });
        }

        Ok(targets)
    }
}

fn create_resources(
    device: &GpuDevice,
    manifest: &MaterialXManifest,
    material_layout: &MaterialParamsLayout,
    resources: &mut HashMap<String, MaterialXResource>,
) -> Result<(), MaterialXError> {
    if !material_layout.is_empty() {
        resources.insert(
            MATERIAL_PARAMS_KEY.to_string(),
            create_material_params_resource(device, material_layout)?,
        );
    }

    for binding in manifest.pixel_bindings() {
        if is_material_param(binding) {
            continue;
        }

        let resource = create_resource_for_binding(device, binding)?;

        resources.insert(binding.name.clone(), resource);
    }

    Ok(())
}

fn create_material_bind_group_layout(
    device: &GpuDevice,
    manifest: &MaterialXManifest,
    material_binding: Option<u32>,
    material_layout: &MaterialParamsLayout,
) -> Result<GpuBindGroupLayout, MaterialXError> {
    let mut entries: Vec<GpuBindGroupLayoutEntry> = Vec::new();

    if let Some(binding) = material_binding {
        if material_layout.is_empty() {
            return Err(MaterialXError::InvalidLayout(
                "Material binding exists without a material layout".into(),
            ));
        }

        let entry = GpuBindGroupLayoutEntry::new(binding, gpu_shader_stage::FRAGMENT);

        let layout = GpuBufferBindingLayout::new();
        layout.set_type(GpuBufferBindingType::Uniform);

        entry.set_buffer(&layout);
        entries.push(entry);
    }

    for binding in manifest.pixel_bindings() {
        if is_material_param(binding) {
            continue;
        }

        let kind = resource_kind(&binding.ty)?;

        let entry = GpuBindGroupLayoutEntry::new(binding.binding, gpu_shader_stage::FRAGMENT);

        match kind {
            ResourceKind::Uniform { .. } => {
                let layout = GpuBufferBindingLayout::new();
                layout.set_type(GpuBufferBindingType::Uniform);
                entry.set_buffer(&layout);
            }

            ResourceKind::ReadOnlyStorage { .. } => {
                let layout = GpuBufferBindingLayout::new();
                layout.set_type(GpuBufferBindingType::ReadOnlyStorage);
                entry.set_buffer(&layout);
            }

            ResourceKind::Texture2D => {
                let layout = GpuTextureBindingLayout::new();
                layout.set_sample_type(GpuTextureSampleType::Float);
                layout.set_view_dimension(GpuTextureViewDimension::N2d);
                entry.set_texture(&layout);
            }

            ResourceKind::FilteringSampler => {
                let layout = GpuSamplerBindingLayout::new();
                layout.set_type(GpuSamplerBindingType::Filtering);
                entry.set_sampler(&layout);
            }
        }

        entries.push(entry);
    }

    let descriptor = GpuBindGroupLayoutDescriptor::new(&entries);
    descriptor.set_label("materialx_group_0_layout");

    Ok(device.create_bind_group_layout(&descriptor)?)
}

fn create_material_bind_group(
    device: &GpuDevice,
    program: &MaterialXProgram,
    resources: &HashMap<String, MaterialXResource>,
) -> Result<GpuBindGroup, MaterialXError> {
    let mut entries: Vec<GpuBindGroupEntry> = Vec::new();

    if let Some(binding) = program.material_binding {
        let entry = binding_entry_for_resource(resources, MATERIAL_PARAMS_KEY, binding)?;

        entries.push(entry);
    }

    let mut bindings = program
        .manifest
        .pixel_bindings()
        .filter(|binding| !is_material_param(binding))
        .collect::<Vec<_>>();

    bindings.sort_by_key(|binding| binding.binding);

    for binding in bindings {
        let entry = binding_entry(resources, binding)?;
        entries.push(entry);
    }

    let descriptor = GpuBindGroupDescriptor::new(&entries, &program.bind_group_layout);

    descriptor.set_label("materialx_group_0_bg");

    Ok(device.create_bind_group(&descriptor))
}

fn binding_entry_for_resource(
    resources: &HashMap<String, MaterialXResource>,
    resource_name: &str,
    binding: u32,
) -> Result<GpuBindGroupEntry, MaterialXError> {
    let resource = resources
        .get(resource_name)
        .ok_or(MaterialXError::NotFound {
            r#type: "resource".to_string(),
            name: resource_name.to_string(),
        })?;

    Ok(match resource {
        MaterialXResource::Buffer { buffer, .. } => {
            GpuBindGroupEntry::new_with_gpu_buffer(binding, buffer)
        }

        MaterialXResource::Texture { view, .. } => {
            GpuBindGroupEntry::new_with_gpu_texture_view(binding, view)
        }

        MaterialXResource::Sampler { sampler } => GpuBindGroupEntry::new(binding, sampler),
    })
}

fn binding_entry(
    resources: &HashMap<String, MaterialXResource>,
    binding: &MaterialXBinding,
) -> Result<GpuBindGroupEntry, MaterialXError> {
    binding_entry_for_resource(resources, &binding.name, binding.binding)
}

fn create_resource_for_binding(
    device: &GpuDevice,
    binding: &MaterialXBinding,
) -> Result<MaterialXResource, MaterialXError> {
    match resource_kind(&binding.ty)? {
        ResourceKind::Uniform { size } => create_uniform_resource(device, size, &binding.name),

        ResourceKind::ReadOnlyStorage { size } => {
            let descriptor = GpuBufferDescriptor::new(
                size,
                gpu_buffer_usage::STORAGE | gpu_buffer_usage::COPY_DST | gpu_buffer_usage::COPY_SRC,
            );

            descriptor.set_label(&format!("materialx_storage_{}", binding.name));

            Ok(MaterialXResource::Buffer {
                buffer: device.create_buffer(&descriptor)?,
                size,
            })
        }

        ResourceKind::Texture2D => {
            let descriptor = GpuTextureDescriptor::new(
                GpuTextureFormat::Rgba8unorm,
                &[js_sys::Number::from(1), js_sys::Number::from(1)],
                gpu_texture_usage::TEXTURE_BINDING | gpu_texture_usage::COPY_DST,
            );

            descriptor.set_label(&format!("materialx_texture_{}", binding.name));

            let texture = device.create_texture(&descriptor)?;

            let view = texture.create_view()?;

            Ok(MaterialXResource::Texture { texture, view })
        }

        ResourceKind::FilteringSampler => {
            let descriptor = GpuSamplerDescriptor::new();

            descriptor.set_mag_filter(web_sys::GpuFilterMode::Linear);

            descriptor.set_min_filter(web_sys::GpuFilterMode::Linear);

            Ok(MaterialXResource::Sampler {
                sampler: device.create_sampler_with_descriptor(&descriptor),
            })
        }
    }
}

fn create_uniform_resource(
    device: &GpuDevice,
    size: u32,
    name: &str,
) -> Result<MaterialXResource, MaterialXError> {
    let size = size.max(16);

    let descriptor = GpuBufferDescriptor::new(
        size,
        gpu_buffer_usage::UNIFORM | gpu_buffer_usage::COPY_DST | gpu_buffer_usage::COPY_SRC,
    );

    descriptor.set_label(&format!("materialx_uniform_{}", name));

    Ok(MaterialXResource::Buffer {
        buffer: device.create_buffer(&descriptor)?,
        size,
    })
}

/// Creates the single generic MaterialParams uniform buffer sized and laid
/// out from `MaterialParamsLayout::build`, regardless of how many graph
/// parameters the MaterialX manifest exposes.
fn create_material_params_resource(
    device: &GpuDevice,
    layout: &MaterialParamsLayout,
) -> Result<MaterialXResource, MaterialXError> {
    let size = layout.size.max(16);

    let descriptor = GpuBufferDescriptor::new(
        size,
        gpu_buffer_usage::UNIFORM | gpu_buffer_usage::COPY_DST | gpu_buffer_usage::COPY_SRC,
    );

    descriptor.set_label("materialx_material_params");

    Ok(MaterialXResource::Buffer {
        buffer: device.create_buffer(&descriptor)?,
        size,
    })
}

fn hash_program(fragment_wgsl: &str, manifest_json: &str) -> u64 {
    let mut hasher = DefaultHasher::new();

    fragment_wgsl.hash(&mut hasher);

    manifest_json.hash(&mut hasher);

    hasher.finish()
}

pub struct DebugTarget {
    label: String,
    buffer: GpuBuffer,
    size: u32,
    payload: DebugPayload,
}

enum DebugPayload {
    Fields(Vec<(String, MaterialValueType, u32)>),
    LightArray,
}

/// Reads every target's buffer back from the GPU and logs decoded values.
/// Takes owned handles (not `&MaterialXState`) so it can be awaited freely.
pub(crate) async fn debug_dump_material(
    device: GpuDevice,
    queue: GpuQueue,
    targets: Vec<DebugTarget>,
) -> Result<(), MaterialXError> {
    for target in targets {
        let bytes = read_buffer(&device, &queue, &target.buffer, target.size).await?;

        match &target.payload {
            DebugPayload::Fields(fields) => {
                for (name, ty, offset) in fields {
                    log_field(name, *ty, &bytes, *offset as usize);
                }
            }
            DebugPayload::LightArray => {
                log_light_data(&target.label, &bytes);
            }
        }
    }

    Ok(())
}

async fn read_buffer(
    device: &GpuDevice,
    queue: &GpuQueue,
    buffer: &GpuBuffer,
    size: u32,
) -> Result<Vec<u8>, MaterialXError> {
    let staging_desc = GpuBufferDescriptor::new(
        size,
        gpu_buffer_usage::MAP_READ | gpu_buffer_usage::COPY_DST,
    );
    staging_desc.set_label("materialx_debug_readback");
    let staging = device.create_buffer(&staging_desc)?;

    let encoder =
        device.create_command_encoder_with_descriptor(&web_sys::GpuCommandEncoderDescriptor::new());

    encoder.copy_buffer_to_buffer_with_u32_and_u32_and_u32(buffer, 0, &staging, 0, size)?;

    let command_buffer = encoder.finish();
    queue.submit(&[command_buffer]);

    wasm_bindgen_futures::JsFuture::from(staging.map_async(web_sys::gpu_map_mode::READ)).await?;

    let mapped = staging.get_mapped_range();
    let bytes = Uint8Array::new(&mapped?.into()).to_vec();
    staging.unmap();

    Ok(bytes)
}

fn log_field(name: &str, ty: MaterialValueType, bytes: &[u8], offset: usize) {
    let f32_at = |o: usize| {
        bytes
            .get(o..o + 4)
            .and_then(|b| b.try_into().ok())
            .map(f32::from_ne_bytes)
            .unwrap_or(f32::NAN)
    };
    let i32_at = |o: usize| {
        bytes
            .get(o..o + 4)
            .and_then(|b| b.try_into().ok())
            .map(i32::from_ne_bytes)
            .unwrap_or(0)
    };
    let u32_at = |o: usize| {
        bytes
            .get(o..o + 4)
            .and_then(|b| b.try_into().ok())
            .map(u32::from_ne_bytes)
            .unwrap_or(0)
    };

    let msg = match ty {
        MaterialValueType::F32 => {
            format!("{name} = {}", f32_at(offset))
        }

        MaterialValueType::I32 => {
            format!("{name} = {}", i32_at(offset))
        }

        MaterialValueType::U32 => {
            format!("{name} = {}", u32_at(offset))
        }

        MaterialValueType::Vec2F => {
            format!("{name} = [{}, {}]", f32_at(offset), f32_at(offset + 4),)
        }

        MaterialValueType::Vec3F => {
            format!(
                "{name} = [{}, {}, {}]",
                f32_at(offset),
                f32_at(offset + 4),
                f32_at(offset + 8),
            )
        }

        MaterialValueType::Vec4F => {
            format!(
                "{name} = [{}, {}, {}, {}]",
                f32_at(offset),
                f32_at(offset + 4),
                f32_at(offset + 8),
                f32_at(offset + 12),
            )
        }

        MaterialValueType::Mat2F => {
            let vals: Vec<String> = (0..4).map(|i| f32_at(offset + i * 4).to_string()).collect();

            format!("{name} = [{}]", vals.join(", "))
        }

        MaterialValueType::Mat3F => {
            let vals: Vec<String> = (0..9).map(|i| f32_at(offset + i * 4).to_string()).collect();

            format!("{name} = [{}]", vals.join(", "))
        }

        MaterialValueType::Mat4F => {
            let vals: Vec<String> = (0..16)
                .map(|i| f32_at(offset + i * 4).to_string())
                .collect();

            format!("{name} = [{}]", vals.join(", "))
        }
    };

    web_sys::console::log_1(&JsValue::from_str(&msg));
}

fn log_light_data(name: &str, bytes: &[u8]) {
    const STRIDE: usize = 48;
    let count = (bytes.len() / STRIDE).min(8); // cap output — buffer is sized for MAX_LIGHT_SOURCES capacity, not active count

    for i in 0..count {
        let base = i * STRIDE;

        let light_type = i32::from_ne_bytes(bytes[base..base + 4].try_into().unwrap());
        let direction = [
            f32::from_ne_bytes(bytes[base + 16..base + 20].try_into().unwrap()),
            f32::from_ne_bytes(bytes[base + 20..base + 24].try_into().unwrap()),
            f32::from_ne_bytes(bytes[base + 24..base + 28].try_into().unwrap()),
        ];
        let color = [
            f32::from_ne_bytes(bytes[base + 32..base + 36].try_into().unwrap()),
            f32::from_ne_bytes(bytes[base + 36..base + 40].try_into().unwrap()),
            f32::from_ne_bytes(bytes[base + 40..base + 44].try_into().unwrap()),
        ];
        let intensity = f32::from_ne_bytes(bytes[base + 44..base + 48].try_into().unwrap());

        web_sys::console::log_1(&JsValue::from_str(&format!(
            "{name}[{i}] = type {light_type} direction {direction:?} color {color:?} intensity {intensity}"
        )));
    }
}
