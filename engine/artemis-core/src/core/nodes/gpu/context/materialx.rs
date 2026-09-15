use crate::core::nodes::gpu::context::utils::{extent2d, make_materialx_vertex_buffer_layouts};

use js_sys::{Array, Uint8Array};
use std::collections::hash_map::DefaultHasher;
use std::collections::{BTreeMap, HashMap};
use std::hash::{Hash, Hasher};
use wasm_bindgen::JsValue;
use web_sys::{
    GpuBindGroup, GpuBindGroupDescriptor, GpuBindGroupEntry, GpuBindGroupLayout,
    GpuBindGroupLayoutDescriptor, GpuBindGroupLayoutEntry, GpuBuffer, GpuBufferBinding,
    GpuBufferBindingLayout, GpuBufferBindingType, GpuBufferDescriptor, GpuColorTargetState,
    GpuCompareFunction, GpuDepthStencilState, GpuDevice, GpuFragmentState, GpuMultisampleState,
    GpuPipelineLayoutDescriptor, GpuPrimitiveState, GpuQueue, GpuRenderPassEncoder,
    GpuRenderPipeline, GpuRenderPipelineDescriptor, GpuSampler, GpuSamplerBindingLayout,
    GpuSamplerBindingType, GpuSamplerDescriptor, GpuShaderModuleDescriptor, GpuTexture,
    GpuTextureAspect, GpuTextureBindingLayout, GpuTextureDescriptor, GpuTextureFormat,
    GpuTextureSampleType, GpuTextureView, GpuTextureViewDescriptor, GpuTextureViewDimension,
    GpuVertexState, gpu_buffer_usage, gpu_shader_stage, gpu_texture_usage,
};

use crate::core::shading::wgsl::assemble_materialx_shader;
use serde::Deserialize;

#[derive(Debug, Clone, Deserialize)]
pub struct MaterialXManifest {
    pub entry: MaterialXEntryPoints,

    #[serde(default)]
    pub output: Option<String>,

    #[serde(default)]
    pub entry_params: Vec<MaterialXEntryParam>,

    #[serde(default)]
    pub bindings: Vec<MaterialXBinding>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct MaterialXEntryPoints {
    pub vertex: String,
    pub pixel: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct MaterialXEntryParam {
    pub name: String,
    #[serde(rename = "type")]
    pub ty: String,

    #[serde(default)]
    pub members: Vec<MaterialXStructMember>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct MaterialXStructMember {
    pub name: String,

    #[serde(rename = "type")]
    pub ty: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct MaterialXBinding {
    pub stage: String,
    pub group: u32,
    pub binding: u32,
    pub name: String,

    #[serde(rename = "type")]
    pub ty: String,
    // buildWgslManifest may contain more fields.
    // They intentionally remain forward-compatible.
}

#[derive(Debug, Clone)]
pub enum MaterialXResource {
    Buffer {
        buffer: GpuBuffer,
        usage: GpuBufferBindingType,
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

#[derive(Debug, Clone)]
struct MaterialField {
    name: String,
    ty: String,
    offset: u32,
    size: u32,
    align: u32,
}

#[derive(Debug, Clone, Default)]
pub struct MaterialParamsLayout {
    fields: Vec<MaterialField>,
    pub size: u32,
    pub align: u32,
}

pub struct MaterialXProgram {
    pub shader_hash: u64,
    pub raw_fragment_wgsl: String,
    pub fragment_wgsl: String,
    pub manifest: MaterialXManifest,

    pub material_layout: MaterialParamsLayout,
    pub material_binding: u32,
}

const MATERIAL_PARAMS_KEY: &str = "__material_params";

#[derive(Debug)]
pub struct MaterialXPipeline {
    pub pipeline: GpuRenderPipeline,
}

#[derive(Debug)]
pub struct MaterialXInstance {
    pub material_id: u32,
    pub program_hash: u64,

    pub resources: HashMap<String, MaterialXResource>,

    pub bind_group_layouts: BTreeMap<u32, GpuBindGroupLayout>,
    pub bind_groups: BTreeMap<u32, GpuBindGroup>,

    pub pipelines: HashMap<u32, MaterialXPipeline>,
}

#[derive(Default)]
pub struct MaterialXState {
    programs: HashMap<u64, MaterialXProgram>,
    materials: HashMap<u32, MaterialXInstance>,
}

impl MaterialParamsLayout {
    fn build(manifest: &MaterialXManifest) -> Result<Self, JsValue> {
        let mut params = manifest
            .pixel_bindings()
            .filter(|binding| is_material_param(binding))
            .collect::<Vec<_>>();

        params.sort_by_key(|binding| binding.binding);

        let mut fields = Vec::with_capacity(params.len());
        let mut offset = 0u32;
        let mut struct_align = 1u32;

        for binding in params {
            let (align, size) = wgsl_align_size(&binding.ty)?;

            offset = align_up(offset, align);

            fields.push(MaterialField {
                name: binding.name.clone(),
                ty: normalize_wgsl_ty(&binding.ty),
                offset,
                size,
                align,
            });

            offset += size;
            struct_align = struct_align.max(align);
        }

        let size = align_up(offset, struct_align);

        Ok(Self {
            fields,
            size,
            align: struct_align,
        })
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
            out.push_str(&format!("    {}: {},\n", field.name, field.ty));
        }

        out.push_str("};\n");

        out
    }
}

fn align_up(value: u32, align: u32) -> u32 {
    debug_assert!(align.is_power_of_two());
    (value + align - 1) & !(align - 1)
}

fn normalize_wgsl_ty(ty: &str) -> String {
    match ty.replace(' ', "").as_str() {
        "vec2<f32>" => "vec2f".into(),
        "vec3<f32>" => "vec3f".into(),
        "vec4<f32>" => "vec4f".into(),

        "mat2x2<f32>" => "mat2x2f".into(),
        "mat3x3<f32>" => "mat3x3f".into(),
        "mat4x4<f32>" => "mat4x4f".into(),

        other => other.into(),
    }
}

fn wgsl_align_size(ty: &str) -> Result<(u32, u32), JsValue> {
    match normalize_wgsl_ty(ty).as_str() {
        "f32" | "i32" | "u32" | "bool" => Ok((4, 4)),

        "vec2f" => Ok((8, 8)),
        "vec3f" => Ok((16, 12)),
        "vec4f" => Ok((16, 16)),

        "mat2x2f" => Ok((8, 32)),
        "mat3x3f" => Ok((16, 48)),
        "mat4x4f" => Ok((16, 64)),

        other => Err(JsValue::from_str(&format!(
            "Unsupported MaterialX material parameter type '{}'",
            other
        ))),
    }
}

/// Host/env/camera/light bindings consistently use a `u_` prefix; graph-exposed
/// uniforms never do. This is what lets us fold the latter with zero generator changes.
fn is_material_param(binding: &MaterialXBinding) -> bool {
    matches!(binding_kind(&binding.ty), Ok(BindingKind::Uniform)) && !binding.name.starts_with("u_")
}

/// No regex dependency: the generator always emits these as single-line declarations.
fn strip_material_uniform_lines(wgsl: &str, layout: &MaterialParamsLayout) -> String {
    let names = layout
        .fields()
        .iter()
        .map(|field| field.name.as_str())
        .collect::<std::collections::HashSet<_>>();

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

fn inject_material_param_aliases(wgsl: &str, layout: &MaterialParamsLayout) -> String {
    if layout.is_empty() {
        return wgsl.to_owned();
    }

    let Some(fn_start) = wgsl.find("fn fragmentMain(") else {
        return wgsl.to_owned();
    };

    let Some(open_brace_rel) = wgsl[fn_start..].find('{') else {
        return wgsl.to_owned();
    };

    let insert_at = fn_start + open_brace_rel + 1;

    let mut aliases = String::new();

    aliases.push_str("\n    // MaterialX packed material parameters\n");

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

    out
}

fn prepare_materialx_fragment_wgsl(
    fragment_wgsl: &str,
    layout: &MaterialParamsLayout,
    material_binding: u32,
) -> String {
    // The MaterialX generator emits its own `struct VertexData` for the
    // fragment stage. Our Rust-owned vertex shader (modes/material.wgsl)
    // already declares the single `VertexData` struct that both stages
    // share (including `material_index`), so the generated one must be
    // stripped unconditionally or the assembled shader fails to compile
    // with a duplicate-struct error.
    let wgsl = strip_generated_vertex_data(fragment_wgsl);

    if layout.is_empty() {
        return wgsl;
    }

    let stripped = strip_material_uniform_lines(&wgsl, layout);

    let with_resource = inject_material_params_resource(&stripped, layout, material_binding);

    inject_material_param_aliases(&with_resource, layout)
}

fn strip_generated_vertex_data(wgsl: &str) -> String {
    let Some(start) = wgsl.find("struct VertexData") else {
        return wgsl.to_owned();
    };

    let Some(open_rel) = wgsl[start..].find('{') else {
        return wgsl.to_owned();
    };

    let open = start + open_rel;

    let mut depth = 0usize;
    let mut close = None;

    for (offset, ch) in wgsl[open..].char_indices() {
        match ch {
            '{' => depth += 1,
            '}' => {
                depth -= 1;
                if depth == 0 {
                    close = Some(open + offset + 1);
                    break;
                }
            }
            _ => {}
        }
    }

    let Some(close) = close else {
        return wgsl.to_owned();
    };

    let mut out = String::with_capacity(wgsl.len());
    out.push_str(&wgsl[..start]);
    out.push_str(&wgsl[close..]);

    out
}

impl MaterialXManifest {
    pub fn fragment_entry_point(&self) -> &str {
        &self.entry.pixel
    }

    pub fn pixel_bindings(&self) -> impl Iterator<Item = &MaterialXBinding> {
        self.bindings.iter().filter(|b| b.stage == "pixel")
    }

    pub fn bindings_for_group(&self, group: u32) -> impl Iterator<Item = &MaterialXBinding> {
        self.bindings.iter().filter(move |b| b.group == group)
    }

    pub fn binding(&self, group: u32, binding: u32) -> Option<&MaterialXBinding> {
        self.bindings
            .iter()
            .find(|b| b.group == group && b.binding == binding)
    }

    pub fn binding_by_name(&self, name: &str) -> Option<&MaterialXBinding> {
        self.bindings.iter().find(|b| b.name == name)
    }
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
    ) -> Result<(), JsValue> {
        if fragment_wgsl.trim().is_empty() {
            return Err(JsValue::from_str("MaterialX fragment WGSL is empty"));
        }

        let manifest: MaterialXManifest = serde_json::from_str(manifest_json)
            .map_err(|e| JsValue::from_str(&format!("MaterialX manifest parse failed: {e}")))?;

        let shader_hash = hash_program(fragment_wgsl, manifest_json);

        if !self.programs.contains_key(&shader_hash) {
            let material_layout = MaterialParamsLayout::build(&manifest)?;
            let material_binding = manifest
                .pixel_bindings()
                .filter(|b| is_material_param(b))
                .map(|b| b.binding)
                .min()
                .unwrap_or(0);
            let prepared_fragment_wgsl =
                prepare_materialx_fragment_wgsl(fragment_wgsl, &material_layout, material_binding);

            self.programs.insert(
                shader_hash,
                MaterialXProgram {
                    shader_hash,
                    raw_fragment_wgsl: fragment_wgsl.to_owned(),
                    fragment_wgsl: prepared_fragment_wgsl,
                    manifest: manifest.clone(),
                    material_layout,
                    material_binding,
                },
            );
        }

        let program = self
            .programs
            .get(&shader_hash)
            .expect("MaterialX program was just inserted");

        let mut instance = MaterialXInstance {
            material_id,
            program_hash: shader_hash,
            resources: HashMap::new(),
            bind_group_layouts: BTreeMap::new(),
            bind_groups: BTreeMap::new(),
            pipelines: HashMap::new(),
        };

        self.create_resources(device, &manifest, program, &mut instance)?;
        self.create_bind_group_layouts(device, &manifest, program, &mut instance)?;
        self.create_bind_groups(device, &manifest, program, &mut instance)?;
        self.materials.insert(material_id, instance);

        Ok(())
    }

    fn write_material_field(
        &self,
        queue: &GpuQueue,
        material_id: u32,
        name: &str,
        bytes: &[u8],
    ) -> Result<(), JsValue> {
        let material = self.get_material(material_id)?;
        let program = self
            .programs
            .get(&material.program_hash)
            .ok_or_else(|| JsValue::from_str("MaterialX program missing"))?;
        let field = program.material_layout.field(name).ok_or_else(|| {
            JsValue::from_str(&format!(
                "MaterialX material parameter '{}' not found",
                name
            ))
        })?;
        if bytes.len() as u32 > field.size {
            return Err(JsValue::from_str(&format!(
                "MaterialX material parameter '{}' write size mismatch",
                name
            )));
        }
        let resource = material
            .resources
            .get(MATERIAL_PARAMS_KEY)
            .ok_or_else(|| JsValue::from_str("MaterialX material params buffer missing"))?;
        let MaterialXResource::Buffer { buffer, .. } = resource else {
            return Err(JsValue::from_str(
                "MaterialX material params resource is not a buffer",
            ));
        };
        // Each MaterialXInstance owns its own dedicated MaterialParams uniform
        // buffer, so the write is simply at the field's offset within it —
        // there is no shared table to index into by material_id.
        queue.write_buffer_with_u32_and_u8_array(buffer, field.offset, &Uint8Array::from(bytes))?;
        Ok(())
    }

    pub fn update_uniform_f32(
        &self,
        queue: &GpuQueue,
        material_id: u32,
        name: &str,
        value: f32,
    ) -> Result<(), JsValue> {
        self.write_material_field(queue, material_id, name, &value.to_ne_bytes())
    }
    pub fn update_uniform_i32(
        &self,
        queue: &GpuQueue,
        material_id: u32,
        name: &str,
        value: i32,
    ) -> Result<(), JsValue> {
        self.write_material_field(queue, material_id, name, &value.to_ne_bytes())
    }
    pub fn update_uniform_u32(
        &self,
        queue: &GpuQueue,
        material_id: u32,
        name: &str,
        value: u32,
    ) -> Result<(), JsValue> {
        self.write_material_field(queue, material_id, name, &value.to_ne_bytes())
    }
    pub fn update_uniform_vec3(
        &self,
        queue: &GpuQueue,
        material_id: u32,
        name: &str,
        value: [f32; 3],
    ) -> Result<(), JsValue> {
        // exactly 12 bytes — vec3 is align-16/size-12, a scalar can legally pack into the
        // trailing 4 bytes, so a padded 16-byte write would clobber the next field.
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
    ) -> Result<(), JsValue> {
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
    ) -> Result<(), JsValue> {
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
    ) -> Result<(), JsValue> {
        if width == 0 || height == 0 {
            return Err(JsValue::from_str(
                "MaterialX texture dimensions must be non-zero",
            ));
        }

        let expected_size = width as usize * height as usize * 4;

        if rgba.len() < expected_size {
            return Err(JsValue::from_str(
                "MaterialX texture data is smaller than width * height * 4",
            ));
        }

        let program_hash = self.get_material(material_id)?.program_hash;

        let manifest = self
            .programs
            .get(&program_hash)
            .ok_or_else(|| JsValue::from_str("MaterialX program missing"))?
            .manifest
            .clone();

        {
            let material = self.get_material_mut(material_id)?;

            let resource = material.resources.get_mut(name).ok_or_else(|| {
                JsValue::from_str(&format!("MaterialX texture '{}' not found", name))
            })?;

            let MaterialXResource::Texture { texture, view } = resource else {
                return Err(JsValue::from_str(&format!(
                    "MaterialX resource '{}' is not a texture",
                    name
                )));
            };

            let texture_desc = GpuTextureDescriptor::new(
                GpuTextureFormat::Rgba8unorm,
                &JsValue::from(extent2d(width, height)),
                gpu_texture_usage::TEXTURE_BINDING | gpu_texture_usage::COPY_DST,
            );

            texture_desc.set_label(&format!("materialx_texture_{}", name));

            let new_texture = device.create_texture(&texture_desc)?;

            let destination = web_sys::GpuTexelCopyTextureInfo::new(&new_texture);

            destination.set_aspect(GpuTextureAspect::All);

            let layout = web_sys::GpuTexelCopyBufferLayout::new();

            layout.set_offset(0.0);
            layout.set_bytes_per_row(width * 4);
            layout.set_rows_per_image(height);

            queue.write_texture_with_u8_array_and_gpu_extent_3d_dict(
                &destination,
                &Uint8Array::from(&rgba[..expected_size]),
                &layout,
                &extent2d(width, height),
            )?;

            let view_desc = GpuTextureViewDescriptor::new();

            view_desc.set_format(GpuTextureFormat::Rgba8unorm);

            view_desc.set_dimension(GpuTextureViewDimension::N2d);

            let new_view = new_texture.create_view_with_descriptor(&view_desc)?;

            *texture = new_texture;
            *view = new_view;
        }

        let mut material = self
            .materials
            .remove(&material_id)
            .ok_or_else(|| JsValue::from_str("MaterialX material not found"))?;

        self.rebuild_material_bind_groups(
            device,
            &mut material,
            &manifest,
            self.programs
                .get(&program_hash)
                .ok_or_else(|| JsValue::from_str("MaterialX program missing"))?,
        )?;

        self.materials.insert(material_id, material);

        Ok(())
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
    ) -> Result<(), JsValue> {
        if width == 0 || height == 0 {
            return Err(JsValue::from_str(
                "MaterialX texture dimensions must be non-zero",
            ));
        }

        // 4 channels, 2 bytes each (half float).
        let expected_size = width as usize * height as usize * 8;

        if rgba16f.len() < expected_size {
            return Err(JsValue::from_str(
                "MaterialX RGBA16F texture data is smaller than width * height * 8",
            ));
        }

        let program_hash = self.get_material(material_id)?.program_hash;

        let manifest = self
            .programs
            .get(&program_hash)
            .ok_or_else(|| JsValue::from_str("MaterialX program missing"))?
            .manifest
            .clone();

        {
            let material = self.get_material_mut(material_id)?;

            let resource = material.resources.get_mut(name).ok_or_else(|| {
                JsValue::from_str(&format!("MaterialX texture '{}' not found", name))
            })?;

            let MaterialXResource::Texture { texture, view } = resource else {
                return Err(JsValue::from_str(&format!(
                    "MaterialX resource '{}' is not a texture",
                    name
                )));
            };

            let texture_desc = GpuTextureDescriptor::new(
                GpuTextureFormat::Rgba16float,
                &JsValue::from(extent2d(width, height)),
                gpu_texture_usage::TEXTURE_BINDING | gpu_texture_usage::COPY_DST,
            );
            texture_desc.set_label(&format!("materialx_texture_{}", name));

            let new_texture = device.create_texture(&texture_desc)?;

            let destination = web_sys::GpuTexelCopyTextureInfo::new(&new_texture);
            destination.set_aspect(GpuTextureAspect::All);

            let layout = web_sys::GpuTexelCopyBufferLayout::new();
            layout.set_offset(0.0);
            layout.set_bytes_per_row(width * 8);
            layout.set_rows_per_image(height);

            queue.write_texture_with_u8_array_and_gpu_extent_3d_dict(
                &destination,
                &Uint8Array::from(&rgba16f[..expected_size]),
                &layout,
                &extent2d(width, height),
            )?;

            let view_desc = GpuTextureViewDescriptor::new();
            view_desc.set_format(GpuTextureFormat::Rgba16float);
            view_desc.set_dimension(GpuTextureViewDimension::N2d);

            let new_view = new_texture.create_view_with_descriptor(&view_desc)?;

            *texture = new_texture;
            *view = new_view;
        }

        let mut material = self
            .materials
            .remove(&material_id)
            .ok_or_else(|| JsValue::from_str("MaterialX material not found"))?;

        self.rebuild_material_bind_groups(
            device,
            &mut material,
            &manifest,
            self.programs
                .get(&program_hash)
                .ok_or_else(|| JsValue::from_str("MaterialX program missing"))?,
        )?;

        self.materials.insert(material_id, material);

        Ok(())
    }

    pub fn update_light_data(
        &mut self,
        device: &GpuDevice,
        queue: &GpuQueue,
        material_id: u32,
        light_data: &[u8],
    ) -> Result<(), JsValue> {
        let material = self.get_material_mut(material_id)?;

        let resource = material
            .resources
            .get_mut("u_lightData")
            .ok_or_else(|| JsValue::from_str("MaterialX u_lightData resource missing"))?;

        let MaterialXResource::Buffer { buffer, .. } = resource else {
            return Err(JsValue::from_str(
                "MaterialX u_lightData resource is not a buffer",
            ));
        };

        queue.write_buffer_with_u32_and_u8_array(buffer, 0, &Uint8Array::from(light_data))?;

        Ok(())
    }

    pub fn update_light_count(
        &self,
        queue: &GpuQueue,
        material_id: u32,
        count: i32,
    ) -> Result<(), JsValue> {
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
    ) -> Result<(), JsValue> {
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
    ) -> Result<(), JsValue> {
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
    ) -> Result<(), JsValue> {
        self.write_named_uniform(queue, material_id, "u_envRadianceMips", &mips.to_ne_bytes())
    }

    pub fn update_env_radiance_samples(
        &self,
        queue: &GpuQueue,
        material_id: u32,
        samples: i32,
    ) -> Result<(), JsValue> {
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
    ) -> Result<(), JsValue> {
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
    ) -> Result<(), JsValue> {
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
    ) -> Result<(), JsValue> {
        let material = self.get_material(material_id)?;

        let resource = material.resources.get(name).ok_or_else(|| {
            JsValue::from_str(&format!("MaterialX host uniform '{}' not found", name))
        })?;

        let MaterialXResource::Buffer { buffer, size, .. } = resource else {
            return Err(JsValue::from_str(&format!(
                "MaterialX host uniform '{}' is not a buffer",
                name
            )));
        };

        if bytes.len() as u32 > *size {
            return Err(JsValue::from_str(&format!(
                "MaterialX host uniform '{}' write exceeds buffer size",
                name
            )));
        }

        queue.write_buffer_with_u32_and_u8_array(buffer, 0, &Uint8Array::from(bytes))?;

        Ok(())
    }

    fn create_resources(
        &self,
        device: &GpuDevice,
        manifest: &MaterialXManifest,
        program: &MaterialXProgram,
        instance: &mut MaterialXInstance,
    ) -> Result<(), JsValue> {
        // One uniform buffer contains every graph-exposed MaterialX parameter,
        // packed per the generic MaterialParamsLayout.
        if !program.material_layout.is_empty() {
            let resource = create_material_params_resource(device, &program.material_layout)?;
            instance
                .resources
                .insert(MATERIAL_PARAMS_KEY.to_string(), resource);
        }

        // All non-material resources retain their original MaterialX binding identity.
        for binding in manifest.pixel_bindings() {
            if is_material_param(binding) {
                continue;
            }

            // The generated shader no longer uses the individual material uniform
            // resource, so it must not be allocated as a WebGPU resource.
            let resource = create_resource_for_binding(device, binding)?;
            instance.resources.insert(binding.name.clone(), resource);
        }

        Ok(())
    }

    fn create_bind_group_layouts(
        &self,
        device: &GpuDevice,
        manifest: &MaterialXManifest,
        program: &MaterialXProgram,
        instance: &mut MaterialXInstance,
    ) -> Result<(), JsValue> {
        let entries = Array::new();

        // The transformed MaterialX shader uses this one uniform binding for
        // all graph-exposed material parameters.
        if !program.material_layout.is_empty() {
            let entry =
                GpuBindGroupLayoutEntry::new(program.material_binding, gpu_shader_stage::FRAGMENT);

            let layout = GpuBufferBindingLayout::new();
            layout.set_type(GpuBufferBindingType::Uniform);
            entry.set_buffer(&layout);

            entries.push(&entry);
        }

        // Preserve every non-material MaterialX binding exactly as reflected.
        for binding in manifest.pixel_bindings() {
            if is_material_param(binding) {
                continue;
            }

            let info = BindingLayoutInfo::from_manifest(binding)?;

            let entry = GpuBindGroupLayoutEntry::new(info.binding, info.visibility);

            match info.kind {
                BindingKind::Uniform => {
                    let layout = GpuBufferBindingLayout::new();
                    layout.set_type(GpuBufferBindingType::Uniform);
                    entry.set_buffer(&layout);
                }

                BindingKind::Storage => {
                    let layout = GpuBufferBindingLayout::new();
                    layout.set_type(GpuBufferBindingType::ReadOnlyStorage);
                    entry.set_buffer(&layout);
                }

                BindingKind::Texture2D => {
                    let layout = GpuTextureBindingLayout::new();
                    layout.set_sample_type(GpuTextureSampleType::Float);
                    layout.set_view_dimension(GpuTextureViewDimension::N2d);
                    entry.set_texture(&layout);
                }

                BindingKind::Sampler => {
                    let layout = GpuSamplerBindingLayout::new();
                    layout.set_type(GpuSamplerBindingType::Filtering);
                    entry.set_sampler(&layout);
                }
            }

            entries.push(&entry);
        }

        let descriptor = GpuBindGroupLayoutDescriptor::new(&entries);
        descriptor.set_label("materialx_group_0_layout");

        let layout = device.create_bind_group_layout(&descriptor)?;

        instance.bind_group_layouts.clear();
        instance.bind_group_layouts.insert(0, layout);

        Ok(())
    }

    fn create_bind_groups(
        &self,
        device: &GpuDevice,
        manifest: &MaterialXManifest,
        program: &MaterialXProgram,
        instance: &mut MaterialXInstance,
    ) -> Result<(), JsValue> {
        self.rebuild_material_bind_groups(device, instance, manifest, program)
    }

    fn rebuild_material_bind_groups(
        &self,
        device: &GpuDevice,
        instance: &mut MaterialXInstance,
        manifest: &MaterialXManifest,
        program: &MaterialXProgram,
    ) -> Result<(), JsValue> {
        let layout = instance
            .bind_group_layouts
            .get(&0)
            .ok_or_else(|| JsValue::from_str("MaterialX group 0 layout missing"))?;

        let entries = Array::new();

        // The single MaterialParams uniform buffer replaces all individual
        // MaterialX graph uniform bindings.
        if !program.material_layout.is_empty() {
            let entry = self.binding_entry_for_resource(
                instance,
                MATERIAL_PARAMS_KEY,
                program.material_binding,
            )?;

            entries.push(&entry.into());
        }

        // Recreate all remaining MaterialX resources.
        let mut bindings = manifest
            .pixel_bindings()
            .filter(|binding| !is_material_param(binding))
            .collect::<Vec<_>>();

        bindings.sort_by_key(|binding| binding.binding);

        for binding in bindings {
            let entry = self.binding_entry(instance, binding)?;
            entries.push(&entry.into());
        }

        let descriptor = GpuBindGroupDescriptor::new(&entries, layout);
        descriptor.set_label("materialx_group_0_bg");

        let bind_group = device.create_bind_group(&descriptor);

        instance.bind_groups.clear();
        instance.bind_groups.insert(0, bind_group);

        Ok(())
    }

    fn binding_entry_for_resource(
        &self,
        instance: &MaterialXInstance,
        resource_name: &str,
        binding: u32,
    ) -> Result<GpuBindGroupEntry, JsValue> {
        let resource = instance.resources.get(resource_name).ok_or_else(|| {
            JsValue::from_str(&format!("Missing MaterialX resource '{}'", resource_name))
        })?;

        Ok(match resource {
            MaterialXResource::Buffer { buffer, .. } => {
                GpuBindGroupEntry::new(binding, &GpuBufferBinding::new(buffer))
            }

            MaterialXResource::Texture { view, .. } => GpuBindGroupEntry::new(binding, view),

            MaterialXResource::Sampler { sampler } => GpuBindGroupEntry::new(binding, sampler),
        })
    }

    fn binding_entry(
        &self,
        instance: &MaterialXInstance,
        binding: &MaterialXBinding,
    ) -> Result<GpuBindGroupEntry, JsValue> {
        let resource = instance.resources.get(&binding.name).ok_or_else(|| {
            JsValue::from_str(&format!("Missing MaterialX resource '{}'", binding.name))
        })?;

        Ok(match resource {
            MaterialXResource::Buffer { buffer, .. } => {
                GpuBindGroupEntry::new(binding.binding, &GpuBufferBinding::new(buffer))
            }

            MaterialXResource::Texture { view, .. } => {
                GpuBindGroupEntry::new(binding.binding, view)
            }

            MaterialXResource::Sampler { sampler } => {
                GpuBindGroupEntry::new(binding.binding, sampler)
            }
        })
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
    ) -> Result<GpuRenderPipeline, JsValue> {
        let program_hash = self.get_material(material_id)?.program_hash;

        let program = self
            .programs
            .get(&program_hash)
            .ok_or_else(|| JsValue::from_str("MaterialX program missing"))?;

        let fragment_wgsl = program.fragment_wgsl.clone();
        let pixel_entry = program.manifest.entry.pixel.clone();

        let material = self.get_material_mut(material_id)?;

        if let Some(existing) = material.pipelines.get(&viewport_id) {
            return Ok(existing.pipeline.clone());
        }

        let material_layout = material
            .bind_group_layouts
            .get(&0)
            .ok_or_else(|| JsValue::from_str("MaterialX group 0 layout missing"))?;

        let pipeline_layouts = Array::new();

        // group 0 = MaterialX
        pipeline_layouts.push(material_layout);

        // group 1 = camera
        pipeline_layouts.push(camera_layout);

        // group 2 = scene objects
        pipeline_layouts.push(object_layout);

        // group 3 = transforms
        pipeline_layouts.push(transform_layout);

        let pipeline_layout =
            device.create_pipeline_layout(&GpuPipelineLayoutDescriptor::new(&pipeline_layouts));

        let shader_source = assemble_materialx_shader(&fragment_wgsl);
        web_sys::console::log_1(
            &format!(
                "\n========== FINAL MATERIALX WGSL BEGIN ==========\n{}\n========== FINAL MATERIALX WGSL END ==========\n",
                shader_source
            )
                .into(),
        );

        let module_desc = GpuShaderModuleDescriptor::new(&shader_source);

        module_desc.set_label(&format!("materialx_shader_{}", material_id));

        let module = device.create_shader_module(&module_desc);

        let vs = GpuVertexState::new(&module);

        vs.set_entry_point("vertexMain");
        vs.set_buffers(&make_materialx_vertex_buffer_layouts());

        let targets = Array::new();

        targets.push(&GpuColorTargetState::new(viewport_format));

        let fs = GpuFragmentState::new(&module, &targets);
        fs.set_entry_point(&pixel_entry);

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

        descriptor.set_label(&format!(
            "materialx_pipeline_{}_{}",
            material_id, viewport_id
        ));

        let pipeline = device.create_render_pipeline(&descriptor);

        material.pipelines.insert(
            viewport_id,
            MaterialXPipeline {
                pipeline: pipeline.clone()?,
            },
        );

        Ok(pipeline?)
    }

    pub fn bind_material(
        &self,
        pass: &GpuRenderPassEncoder,
        material_id: u32,
    ) -> Result<(), JsValue> {
        let material = self.get_material(material_id)?;

        if let Some(group0) = material.bind_groups.get(&0) {
            pass.set_bind_group(0, Some(group0));
        }

        Ok(())
    }

    fn get_material(&self, material_id: u32) -> Result<&MaterialXInstance, JsValue> {
        self.materials.get(&material_id).ok_or_else(|| {
            JsValue::from_str(&format!("MaterialX material {} not found", material_id))
        })
    }

    fn get_material_mut(&mut self, material_id: u32) -> Result<&mut MaterialXInstance, JsValue> {
        self.materials.get_mut(&material_id).ok_or_else(|| {
            JsValue::from_str(&format!("MaterialX material {} not found", material_id))
        })
    }
}

struct BindingLayoutInfo {
    binding: u32,
    visibility: u32,
    kind: BindingKind,
}

#[derive(Clone, Copy)]
enum BindingKind {
    Uniform,
    Storage,
    Texture2D,
    Sampler,
}

impl BindingLayoutInfo {
    fn uniform(binding: u32, _name: &'static str) -> Self {
        Self {
            binding,
            visibility: gpu_shader_stage::VERTEX | gpu_shader_stage::FRAGMENT,
            kind: BindingKind::Uniform,
        }
    }

    fn from_manifest(binding: &MaterialXBinding) -> Result<Self, JsValue> {
        let kind = binding_kind(&binding.ty)?;

        Ok(Self {
            binding: binding.binding,
            visibility: match binding.stage.as_str() {
                "vertex" => gpu_shader_stage::VERTEX,

                "pixel" | "fragment" => gpu_shader_stage::FRAGMENT,

                _ => gpu_shader_stage::VERTEX | gpu_shader_stage::FRAGMENT,
            },
            kind,
        })
    }
}

fn binding_kind(ty: &str) -> Result<BindingKind, JsValue> {
    if ty == "sampler" {
        return Ok(BindingKind::Sampler);
    }

    if ty.starts_with("texture_") {
        return Ok(BindingKind::Texture2D);
    }

    if ty.starts_with("array<") {
        return Ok(BindingKind::Storage);
    }

    if ty.starts_with("mat")
        || ty.starts_with("vec")
        || ty == "f32"
        || ty == "i32"
        || ty == "u32"
        || ty.contains("bool")
    {
        return Ok(BindingKind::Uniform);
    }

    Err(JsValue::from_str(&format!(
        "Unsupported MaterialX WGSL resource type '{}'",
        ty
    )))
}

fn create_resource_for_binding(
    device: &GpuDevice,
    binding: &MaterialXBinding,
) -> Result<MaterialXResource, JsValue> {
    match binding_kind(&binding.ty)? {
        BindingKind::Uniform => {
            create_uniform_resource(device, uniform_size_for_type(&binding.ty), &binding.name)
        }

        BindingKind::Storage => {
            let size = storage_size_for_type(&binding.ty);

            let descriptor = GpuBufferDescriptor::new(
                size as f64,
                gpu_buffer_usage::STORAGE | gpu_buffer_usage::COPY_DST | gpu_buffer_usage::COPY_SRC,
            );

            descriptor.set_label(&format!("materialx_storage_{}", binding.name));

            Ok(MaterialXResource::Buffer {
                buffer: device.create_buffer(&descriptor)?,
                usage: GpuBufferBindingType::ReadOnlyStorage,
                size,
            })
        }

        BindingKind::Texture2D => {
            let descriptor = GpuTextureDescriptor::new(
                GpuTextureFormat::Rgba8unorm,
                &JsValue::from(extent2d(1, 1)),
                gpu_texture_usage::TEXTURE_BINDING | gpu_texture_usage::COPY_DST,
            );

            descriptor.set_label(&format!("materialx_texture_{}", binding.name));

            let texture = device.create_texture(&descriptor)?;

            let view = texture.create_view()?;

            Ok(MaterialXResource::Texture { texture, view })
        }

        BindingKind::Sampler => {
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
) -> Result<MaterialXResource, JsValue> {
    let descriptor = GpuBufferDescriptor::new(
        size.max(16) as f64,
        gpu_buffer_usage::UNIFORM | gpu_buffer_usage::COPY_DST | gpu_buffer_usage::COPY_SRC,
    );

    descriptor.set_label(&format!("materialx_uniform_{}", name));

    Ok(MaterialXResource::Buffer {
        buffer: device.create_buffer(&descriptor)?,
        usage: GpuBufferBindingType::Uniform,
        size: size.max(16),
    })
}

/// Creates the single generic MaterialParams uniform buffer sized and laid
/// out from `MaterialParamsLayout::build`, regardless of how many graph
/// parameters the MaterialX manifest exposes.
fn create_material_params_resource(
    device: &GpuDevice,
    layout: &MaterialParamsLayout,
) -> Result<MaterialXResource, JsValue> {
    let size = layout.size.max(16);

    let descriptor = GpuBufferDescriptor::new(
        size as f64,
        gpu_buffer_usage::UNIFORM | gpu_buffer_usage::COPY_DST | gpu_buffer_usage::COPY_SRC,
    );
    descriptor.set_label("materialx_material_params");
    let buffer = device.create_buffer(&descriptor)?;

    Ok(MaterialXResource::Buffer {
        buffer,
        usage: GpuBufferBindingType::Uniform,
        size,
    })
}

fn uniform_size_for_type(ty: &str) -> u32 {
    let normalized = ty.replace(' ', "");

    match normalized.as_str() {
        "f32" | "i32" | "u32" => 16,

        "vec2f" | "vec2<f32>" => 16,

        "vec3f" | "vec3<f32>" => 16,

        "vec4f" | "vec4<f32>" => 16,

        "mat2x2f" | "mat2x2<f32>" => 32,

        "mat3x3f" | "mat3x3<f32>" => 48,

        "mat4x4f" | "mat4x4<f32>" => 64,

        _ => 16,
    }
}

fn storage_size_for_type(ty: &str) -> u32 {
    if ty.contains("LightData") {
        // Keep this aligned with the actual MaterialX generator's
        // maximum light count and flattened LightData ABI.
        return 16 * 16 * 64;
    }

    256
}

fn hash_program(fragment_wgsl: &str, manifest_json: &str) -> u64 {
    let mut hasher = DefaultHasher::new();

    fragment_wgsl.hash(&mut hasher);

    manifest_json.hash(&mut hasher);

    hasher.finish()
}

pub(crate) struct DebugTarget {
    label: String,
    buffer: GpuBuffer,
    size: u32,
    payload: DebugPayload,
}

enum DebugPayload {
    /// (name, wgsl type, byte offset into the buffer)
    Fields(Vec<(String, String, u32)>),
    LightArray,
}

impl MaterialXState {
    /// Synchronous — just clones out the buffer handles + metadata needed to
    /// decode them. Cloning a GpuBuffer/GpuDevice/GpuQueue is cheap (they're
    /// thin JsValue wrappers), which is what lets the actual readback happen
    /// without holding any borrow of GPU_CONTEXT across an await point.
    pub(crate) fn collect_debug_targets(
        &self,
        material_id: u32,
    ) -> Result<Vec<DebugTarget>, JsValue> {
        let material = self.get_material(material_id)?;
        let program = self
            .programs
            .get(&material.program_hash)
            .ok_or_else(|| JsValue::from_str("MaterialX program missing"))?;

        let mut targets = Vec::new();

        if !program.material_layout.is_empty() {
            if let Some(MaterialXResource::Buffer { buffer, size, .. }) =
                material.resources.get(MATERIAL_PARAMS_KEY)
            {
                let fields = program
                    .material_layout
                    .fields()
                    .iter()
                    .map(|f| (f.name.clone(), f.ty.clone(), f.offset))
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

            let Some(MaterialXResource::Buffer { buffer, size, .. }) =
                material.resources.get(&binding.name)
            else {
                continue; // textures/samplers aren't dumped here
            };

            let payload = if binding.ty.contains("LightData") {
                DebugPayload::LightArray
            } else {
                DebugPayload::Fields(vec![(binding.name.clone(), binding.ty.clone(), 0)])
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

/// Reads every target's buffer back from the GPU and logs decoded values.
/// Takes owned handles (not `&MaterialXState`) so it can be awaited freely.
pub(crate) async fn debug_dump_material(
    device: GpuDevice,
    queue: GpuQueue,
    targets: Vec<DebugTarget>,
) -> Result<(), JsValue> {
    for target in targets {
        let bytes = read_buffer(&device, &queue, &target.buffer, target.size).await?;

        match &target.payload {
            DebugPayload::Fields(fields) => {
                web_sys::console::log_1(&JsValue::from_str(&format!("-- {} --", target.label)));
                for (name, ty, offset) in fields {
                    log_field(name, ty, &bytes, *offset as usize);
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
) -> Result<Vec<u8>, JsValue> {
    let staging_desc = GpuBufferDescriptor::new(
        size as f64,
        gpu_buffer_usage::MAP_READ | gpu_buffer_usage::COPY_DST,
    );
    staging_desc.set_label("materialx_debug_readback");
    let staging = device.create_buffer(&staging_desc)?;

    let encoder =
        device.create_command_encoder_with_descriptor(&web_sys::GpuCommandEncoderDescriptor::new());

    encoder.copy_buffer_to_buffer_with_u32_and_u32_and_u32(buffer, 0, &staging, 0, size)?;

    queue.submit(&Array::of1(&encoder.finish()));

    wasm_bindgen_futures::JsFuture::from(staging.map_async(web_sys::gpu_map_mode::READ)).await?;

    let mapped = staging.get_mapped_range();
    let bytes = Uint8Array::new(&mapped?.into()).to_vec();
    staging.unmap();

    Ok(bytes)
}

fn log_field(name: &str, ty: &str, bytes: &[u8], offset: usize) {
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

    let msg = match normalize_wgsl_ty(ty).as_str() {
        "f32" => format!("{name} = {}", f32_at(offset)),
        "i32" => format!("{name} = {}", i32_at(offset)),
        "u32" | "bool" => format!("{name} = {}", u32_at(offset)),
        "vec2f" => format!("{name} = [{}, {}]", f32_at(offset), f32_at(offset + 4)),
        "vec3f" => format!(
            "{name} = [{}, {}, {}]",
            f32_at(offset),
            f32_at(offset + 4),
            f32_at(offset + 8),
        ),
        "vec4f" => format!(
            "{name} = [{}, {}, {}, {}]",
            f32_at(offset),
            f32_at(offset + 4),
            f32_at(offset + 8),
            f32_at(offset + 12),
        ),
        "mat4x4f" => {
            let vals: Vec<String> = (0..16)
                .map(|i| f32_at(offset + i * 4).to_string())
                .collect();
            format!("{name} = [{}]", vals.join(", "))
        }
        other => format!("{name} : unhandled type '{other}', raw = {bytes:?}"),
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
