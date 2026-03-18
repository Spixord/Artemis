use crate::core::overlay::pick_shaders::{EDGE_PICK_WGSL, FACE_PICK_WGSL, VERTEX_PICK_WGSL};
use crate::core::overlay::state::OverlayMode;
use bytemuck::{Pod, Zeroable};
use js_sys::{Promise, Uint8Array};
use wasm_bindgen::JsValue;
use web_sys::{
    GpuBindGroup, GpuBindGroupDescriptor, GpuBindGroupEntry, GpuBindGroupLayout,
    GpuBindGroupLayoutDescriptor, GpuBindGroupLayoutEntry, GpuBuffer, GpuBufferBinding,
    GpuBufferBindingLayout, GpuBufferBindingType, GpuBufferDescriptor, GpuComputePipeline,
    GpuComputePipelineDescriptor, GpuDevice, GpuPipelineLayoutDescriptor, GpuProgrammableStage,
    GpuQueue, GpuShaderModuleDescriptor, gpu_buffer_usage, gpu_shader_stage,
};

#[repr(C)]
#[derive(Clone, Copy, Pod, Zeroable)]
pub struct RayParams {
    pub origin: [f32; 3],
    pub threshold: f32,
    pub direction: [f32; 3],
    pub prim_count: u32,
    pub inv_dir: [f32; 3],
    pub _pad: u32,
}

pub struct GpuPickPipelines {
    pub layout: GpuBindGroupLayout,
    pub face: GpuComputePipeline,
    pub edge: GpuComputePipeline,
    pub vertex: GpuComputePipeline,
}

impl GpuPickPipelines {
    pub fn new(device: &GpuDevice) -> Result<Self, JsValue> {
        let layout = Self::make_layout(device)?;
        let face = Self::compile(device, &layout, FACE_PICK_WGSL, "pick_face")?;
        let edge = Self::compile(device, &layout, EDGE_PICK_WGSL, "pick_edge")?;
        let vertex = Self::compile(device, &layout, VERTEX_PICK_WGSL, "pick_vertex")?;
        Ok(Self {
            layout,
            face,
            edge,
            vertex,
        })
    }

    fn make_layout(device: &GpuDevice) -> Result<GpuBindGroupLayout, JsValue> {
        let entries = js_sys::Array::new();

        {
            let e = GpuBindGroupLayoutEntry::new(0, gpu_shader_stage::COMPUTE);
            let bl = GpuBufferBindingLayout::new();
            bl.set_type(GpuBufferBindingType::Uniform);
            e.set_buffer(&bl);
            entries.push(&e);
        }

        for i in 1u32..=3u32 {
            let e = GpuBindGroupLayoutEntry::new(i, gpu_shader_stage::COMPUTE);
            let bl = GpuBufferBindingLayout::new();
            bl.set_type(GpuBufferBindingType::ReadOnlyStorage);
            e.set_buffer(&bl);
            entries.push(&e);
        }

        {
            let e = GpuBindGroupLayoutEntry::new(4, gpu_shader_stage::COMPUTE);
            let bl = GpuBufferBindingLayout::new();
            bl.set_type(GpuBufferBindingType::Storage);
            e.set_buffer(&bl);
            entries.push(&e);
        }

        let desc = GpuBindGroupLayoutDescriptor::new(&entries);
        desc.set_label("gpu_pick_bgl");
        device.create_bind_group_layout(&desc)
    }

    fn compile(
        device: &GpuDevice,
        layout: &GpuBindGroupLayout,
        wgsl: &str,
        label: &str,
    ) -> Result<GpuComputePipeline, JsValue> {
        let sm = GpuShaderModuleDescriptor::new(wgsl);
        sm.set_label(label);
        let module = device.create_shader_module(&sm);

        let stage = GpuProgrammableStage::new(&module);
        stage.set_entry_point("main");

        let bgls = js_sys::Array::new();
        bgls.push(layout);
        let pl_desc = GpuPipelineLayoutDescriptor::new(&bgls);
        pl_desc.set_label(&format!("{}_pl", label));
        let pl = device.create_pipeline_layout(&pl_desc);

        let desc = GpuComputePipelineDescriptor::new(&pl, &stage);
        desc.set_label(label);
        Ok(device.create_compute_pipeline(&desc))
    }
}

// ---------------------------------------------------------------------------
// Per-overlay pick GPU resources.
//
// Owns:
//   ray_params_buf  — uniform written before each dispatch
//   prim_data_buf   — topology buffer rebuilt when topology_version changes:
//                     face mode  → tri indices  (u32 × 3 per tri)
//                     edge mode  → edge pairs   (u32 × 2 per edge)
//                     vertex mode → unused (placeholder)
//   face_ids_buf    — tri→face mapping (face mode only; placeholder otherwise)
//   result_buf      — 2 × u32 storage, written by shader
//   readback_buf    — MAP_READ staging, copied from result_buf
//   placeholder_buf — 4-byte zero buffer for unused bindings
// ---------------------------------------------------------------------------

#[derive(Debug)]
pub struct GpuPickState {
    ray_params_buf: GpuBuffer,
    result_buf: GpuBuffer,
    readback_buf: GpuBuffer,
    placeholder_buf: GpuBuffer,

    // Cached topology buffers
    face_prim_buf: Option<GpuBuffer>,
    face_ids_buf: Option<GpuBuffer>,
    face_topo_version: u32,

    edge_prim_buf: Option<GpuBuffer>,
    edge_topo_version: u32,
    edge_threshold_bits: u32,

    vertex_topo_version: u32,
}

impl GpuPickState {
    pub fn new(device: &GpuDevice) -> Result<Self, JsValue> {
        let ray_params_buf = device.create_buffer(&{
            let d = GpuBufferDescriptor::new(
                size_of::<RayParams>() as f64,
                gpu_buffer_usage::UNIFORM | gpu_buffer_usage::COPY_DST,
            );
            d.set_label("pick_ray_params");
            d
        })?;

        let result_buf = device.create_buffer(&{
            let d = GpuBufferDescriptor::new(
                8.0,
                gpu_buffer_usage::STORAGE | gpu_buffer_usage::COPY_SRC | gpu_buffer_usage::COPY_DST,
            );
            d.set_label("pick_result");
            d
        })?;

        let readback_buf = device.create_buffer(&{
            let d = GpuBufferDescriptor::new(
                8.0,
                gpu_buffer_usage::MAP_READ | gpu_buffer_usage::COPY_DST,
            );
            d.set_label("pick_readback");
            d
        })?;

        let placeholder_buf = device.create_buffer(&{
            let d = GpuBufferDescriptor::new(
                4.0,
                gpu_buffer_usage::STORAGE | gpu_buffer_usage::COPY_DST,
            );
            d.set_label("pick_placeholder");
            d
        })?;

        Ok(Self {
            ray_params_buf,
            result_buf,
            readback_buf,
            placeholder_buf,
            face_prim_buf: None,
            face_ids_buf: None,
            face_topo_version: u32::MAX,
            edge_prim_buf: None,
            edge_topo_version: u32::MAX,
            edge_threshold_bits: u32::MAX,
            vertex_topo_version: u32::MAX,
        })
    }

    pub fn ensure_face_buffers(
        &mut self,
        device: &GpuDevice,
        queue: &GpuQueue,
        topo_version: u32,
        indices: &[u32],
        tri_face_ids: &[u32],
    ) -> Result<(), JsValue> {
        if self.face_topo_version == topo_version {
            return Ok(());
        }
        self.face_prim_buf = Some(upload_u32(device, queue, indices, "pick_face_indices")?);
        self.face_ids_buf = Some(upload_u32(device, queue, tri_face_ids, "pick_face_ids")?);
        self.face_topo_version = topo_version;
        Ok(())
    }

    pub fn ensure_edge_buffers(
        &mut self,
        device: &GpuDevice,
        queue: &GpuQueue,
        topo_version: u32,
        edge_pairs: &[u32],
        threshold: f32,
    ) -> Result<(), JsValue> {
        let threshold_bits = threshold.to_bits();
        if self.edge_topo_version == topo_version && self.edge_threshold_bits == threshold_bits {
            return Ok(());
        }
        self.edge_prim_buf = Some(upload_u32(device, queue, edge_pairs, "pick_edge_pairs")?);
        self.edge_topo_version = topo_version;
        self.edge_threshold_bits = threshold_bits;
        Ok(())
    }

    pub fn notify_vertex_version(&mut self, topo_version: u32) {
        self.vertex_topo_version = topo_version;
    }

    pub fn dispatch(
        &self,
        mode: OverlayMode,
        pipelines: &GpuPickPipelines,
        device: &GpuDevice,
        queue: &GpuQueue,
        position_buf: &GpuBuffer,
        ray: &RayParams,
    ) -> Result<(), JsValue> {
        // Write ray params
        queue
            .write_buffer_with_u32_and_u8_array(
                &self.ray_params_buf,
                0,
                &Uint8Array::from(bytemuck::bytes_of(ray)),
            )
            .map_err(|e| e)?;

        // Clear result to sentinel so atomicMin works correctly
        let sentinel = [0xFFFF_FFFFu32, 0xFFFF_FFFFu32];
        queue
            .write_buffer_with_u32_and_u8_array(
                &self.result_buf,
                0,
                &Uint8Array::from(bytemuck::cast_slice::<u32, u8>(&sentinel)),
            )
            .map_err(|e| e)?;

        let (pipeline, prim_buf, ids_buf) =
            match mode {
                OverlayMode::Face => {
                    let pb = self.face_prim_buf.as_ref().ok_or_else(|| {
                        JsValue::from_str("pick dispatch: face buffers not built")
                    })?;
                    let ib = self
                        .face_ids_buf
                        .as_ref()
                        .ok_or_else(|| JsValue::from_str("pick dispatch: face id buf not built"))?;
                    (&pipelines.face, pb, ib)
                }
                OverlayMode::Edge => {
                    let pb = self.edge_prim_buf.as_ref().ok_or_else(|| {
                        JsValue::from_str("pick dispatch: edge buffers not built")
                    })?;
                    (&pipelines.edge, pb, &self.placeholder_buf)
                }
                OverlayMode::Vertex => (
                    &pipelines.vertex,
                    &self.placeholder_buf,
                    &self.placeholder_buf,
                ),
            };

        let bind_group =
            self.make_bind_group(device, &pipelines.layout, position_buf, prim_buf, ids_buf)?;

        let encoder = device
            .create_command_encoder_with_descriptor(&web_sys::GpuCommandEncoderDescriptor::new());

        let pass =
            encoder.begin_compute_pass_with_descriptor(&web_sys::GpuComputePassDescriptor::new());
        pass.set_pipeline(pipeline);
        pass.set_bind_group(0, Some(&bind_group));
        pass.dispatch_workgroups(1); // 1 workgroup × 64 threads
        pass.end();

        encoder.copy_buffer_to_buffer_with_u32_and_u32_and_f64(
            &self.result_buf,
            0,
            &self.readback_buf,
            0,
            8.0,
        )?;

        let cmds = js_sys::Array::new();
        cmds.push(&encoder.finish());
        queue.submit(&cmds);

        Ok(())
    }

    /// Returns a JS Promise that resolves once the GPU readback buffer is mapped.
    /// Await this on the JS/wasm side before calling `finish_map_read`.
    pub fn map_readback_async(&self) -> Promise {
        self.readback_buf
            .map_async_with_u32(web_sys::gpu_map_mode::READ, 0)
    }

    pub fn finish_map_read(&self) -> Option<u32> {
        let mapped = self.readback_buf.get_mapped_range().ok()?;

        let view = js_sys::Uint32Array::new(&mapped);

        let hit_id = view.get_index(0);

        self.readback_buf.unmap();

        if hit_id == 0xFFFF_FFFF {
            None
        } else {
            Some(hit_id)
        }
    }

    fn make_bind_group(
        &self,
        device: &GpuDevice,
        layout: &GpuBindGroupLayout,
        position_buf: &GpuBuffer,
        prim_buf: &GpuBuffer,
        ids_buf: &GpuBuffer,
    ) -> Result<GpuBindGroup, JsValue> {
        let entries = js_sys::Array::new();
        entries.push(&GpuBindGroupEntry::new(
            0,
            &GpuBufferBinding::new(&self.ray_params_buf),
        ));
        entries.push(&GpuBindGroupEntry::new(
            1,
            &GpuBufferBinding::new(position_buf),
        ));
        entries.push(&GpuBindGroupEntry::new(2, &GpuBufferBinding::new(prim_buf)));
        entries.push(&GpuBindGroupEntry::new(3, &GpuBufferBinding::new(ids_buf)));
        entries.push(&GpuBindGroupEntry::new(
            4,
            &GpuBufferBinding::new(&self.result_buf),
        ));

        let desc = GpuBindGroupDescriptor::new(&entries, layout);
        desc.set_label("pick_bg");
        Ok(device.create_bind_group(&desc))
    }
}

fn upload_u32(
    device: &GpuDevice,
    queue: &GpuQueue,
    data: &[u32],
    label: &str,
) -> Result<GpuBuffer, JsValue> {
    // Minimum 4 bytes — WebGPU rejects zero-size buffers.
    let byte_len = (data.len() * 4).max(4) as f64;
    let d = GpuBufferDescriptor::new(
        byte_len,
        gpu_buffer_usage::STORAGE | gpu_buffer_usage::COPY_DST,
    );
    d.set_label(label);
    let buf = device.create_buffer(&d)?;

    if !data.is_empty() {
        queue
            .write_buffer_with_u32_and_u8_array(
                &buf,
                0,
                &Uint8Array::from(bytemuck::cast_slice::<u32, u8>(data)),
            )
            .map_err(|e| e)?;
    }

    Ok(buf)
}
