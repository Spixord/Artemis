use js_sys::{Array, Promise};
use wasm_bindgen::JsValue;
use web_sys::{
    GpuBuffer, GpuBufferDescriptor, GpuCommandEncoderDescriptor, GpuDevice, GpuExtent3dDict,
    GpuQueue, GpuTexelCopyBufferInfo, GpuTexelCopyTextureInfo, GpuTexture, GpuTextureFormat,
    gpu_buffer_usage,
};

pub struct InspectedTexture {
    pub name: String,
    pub texture: GpuTexture,
    pub width: u32,
    pub height: u32,
    pub format: GpuTextureFormat,
}

/// Pending async readback in flight.
pub struct PendingReadback {
    pub name: String,
    pub buf: GpuBuffer,
    pub width: u32,
    pub height: u32,
    pub bytes_per_row_aligned: u32,
    pub promise: Promise,
}

pub struct TexInspector {
    registered: Vec<InspectedTexture>,
}

impl TexInspector {
    pub fn new() -> Self {
        Self {
            registered: Vec::new(),
        }
    }

    /// Register or replace a named texture for inspection.
    /// Call this whenever you (re)create a texture you want to be able to inspect.
    pub fn register(
        &mut self,
        name: impl Into<String>,
        texture: GpuTexture,
        width: u32,
        height: u32,
        format: GpuTextureFormat,
    ) {
        let name = name.into();
        if let Some(slot) = self.registered.iter_mut().find(|t| t.name == name) {
            slot.texture = texture;
            slot.width = width;
            slot.height = height;
            slot.format = format;
        } else {
            self.registered.push(InspectedTexture {
                name,
                texture,
                width,
                height,
                format,
            });
        }
    }

    pub fn list_names(&self) -> Vec<String> {
        self.registered.iter().map(|t| t.name.clone()).collect()
    }

    /// Kick off an async GPU to CPU readback for the named texture.
    /// Returns the pending readback struct; caller stores it, then calls finish() after
    /// the promise resolves.
    pub fn begin_capture(
        &self,
        name: &str,
        device: &GpuDevice,
        queue: &GpuQueue,
    ) -> Result<PendingReadback, JsValue> {
        let slot = self
            .registered
            .iter()
            .find(|t| t.name == name)
            .ok_or_else(|| {
                JsValue::from_str(&format!("tex_inspector: '{}' not registered", name))
            })?;

        let bytes_per_row_aligned_u64 = ((u64::from(slot.width) * 4 + 255) / 256) * 256;
        let total_bytes_u64 = bytes_per_row_aligned_u64
            .checked_mul(u64::from(slot.height))
            .ok_or_else(|| JsValue::from_str("tex_inspector: readback size overflow"))?;

        let bd = GpuBufferDescriptor::new(
            total_bytes_u64 as f64,
            gpu_buffer_usage::MAP_READ | gpu_buffer_usage::COPY_DST,
        );
        bd.set_label(&format!("tex_inspect_readback_{}", name));
        let buf = device.create_buffer(&bd)?;

        let encoder =
            device.create_command_encoder_with_descriptor(&GpuCommandEncoderDescriptor::new());

        let src = GpuTexelCopyTextureInfo::new(&slot.texture);
        src.set_mip_level(0);

        let dst = GpuTexelCopyBufferInfo::new(&buf);
        dst.set_offset(0.0);
        dst.set_bytes_per_row(bytes_per_row_aligned_u64 as u32);

        let extent = {
            let e = GpuExtent3dDict::new(slot.width);
            e.set_height(slot.height);
            e.set_depth_or_array_layers(1);
            e
        };

        encoder.copy_texture_to_buffer_with_gpu_extent_3d_dict(&src, &dst, &extent)?;

        let cmds = Array::new();
        cmds.push(&encoder.finish());
        queue.submit(&cmds);

        let promise = buf.map_async_with_u32(web_sys::gpu_map_mode::READ, 0);

        Ok(PendingReadback {
            name: name.to_string(),
            buf,
            width: slot.width,
            height: slot.height,
            bytes_per_row_aligned: bytes_per_row_aligned_u64 as u32,
            promise,
        })
    }

    /// Call after the promise from begin_capture() resolves.
    /// Returns raw RGBA bytes (width * height * 4).
    pub fn finish_capture(readback: &PendingReadback) -> Result<Vec<u8>, JsValue> {
        let mapped = readback.buf.get_mapped_range()?;
        let src_u32 = js_sys::Uint32Array::new(&mapped);

        let w = readback.width as usize;
        let h = readback.height as usize;
        let stride = (readback.bytes_per_row_aligned / 4) as usize;

        let pixel_bytes = w
            .checked_mul(h)
            .and_then(|n| n.checked_mul(4))
            .ok_or_else(|| JsValue::from_str("tex_inspector: output size overflow"))?;

        let mut rgba = vec![0u8; pixel_bytes];

        for row in 0..h {
            for col in 0..w {
                let raw = src_u32.get_index((row * stride + col) as u32);
                let out_base = (row * w + col) * 4;
                if raw == 0 {
                    rgba[out_base] = 0;
                    rgba[out_base + 1] = 0;
                    rgba[out_base + 2] = 0;
                    rgba[out_base + 3] = 255;
                } else {
                    let id = raw - 1;
                    let hue = ((id.wrapping_mul(2654435761)) >> 8) as u8;
                    rgba[out_base] = hue;
                    rgba[out_base + 1] = 255 - hue;
                    rgba[out_base + 2] = (hue << 3) | (hue >> 5);
                    rgba[out_base + 3] = 255;
                }
            }
        }

        readback.buf.unmap();
        Ok(rgba)
    }
}
