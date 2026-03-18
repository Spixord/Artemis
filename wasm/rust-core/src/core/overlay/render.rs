use crate::core::overlay::shaders::{EDGE_OVERLAY_WGSL, FACE_OVERLAY_WGSL, VERTEX_OVERLAY_WGSL};
use crate::core::overlay::state::{OverlayCpuData, OverlayGpuData, OverlayHandle, OverlayMode};
use js_sys::{Array, Float32Array};
use wasm_bindgen::JsValue;
use web_sys::{
    GpuBindGroup, GpuBindGroupDescriptor, GpuBindGroupEntry, GpuBindGroupLayout,
    GpuBindGroupLayoutDescriptor, GpuBindGroupLayoutEntry, GpuBuffer, GpuBufferBinding,
    GpuBufferBindingLayout, GpuBufferBindingType, GpuBufferDescriptor, GpuColorTargetState,
    GpuCommandEncoderDescriptor, GpuCompareFunction, GpuDepthStencilState, GpuDevice,
    GpuFragmentState, GpuIndexFormat, GpuLoadOp, GpuMultisampleState, GpuPipelineLayoutDescriptor,
    GpuPrimitiveState, GpuPrimitiveTopology, GpuQueue, GpuRenderPassColorAttachment,
    GpuRenderPassDepthStencilAttachment, GpuRenderPassDescriptor, GpuRenderPipeline,
    GpuRenderPipelineDescriptor, GpuShaderModuleDescriptor, GpuStoreOp, GpuTextureFormat,
    GpuTextureView, GpuVertexAttribute, GpuVertexBufferLayout, GpuVertexFormat, GpuVertexState,
    GpuVertexStepMode, gpu_buffer_usage, gpu_shader_stage,
};

pub fn make_selection_layout(device: &GpuDevice) -> Result<GpuBindGroupLayout, JsValue> {
    let e = GpuBindGroupLayoutEntry::new(0, gpu_shader_stage::VERTEX | gpu_shader_stage::FRAGMENT);
    let bl = GpuBufferBindingLayout::new();
    bl.set_type(GpuBufferBindingType::ReadOnlyStorage);
    e.set_buffer(&bl);
    let entries = Array::new();
    entries.push(&e);
    let desc = GpuBindGroupLayoutDescriptor::new(&entries);
    desc.set_label("selection_layout");
    device.create_bind_group_layout(&desc)
}

fn make_selection_bind_group(
    device: &GpuDevice,
    layout: &GpuBindGroupLayout,
    sel_buf: &GpuBuffer,
) -> GpuBindGroup {
    let entries = Array::new();
    entries.push(&GpuBindGroupEntry::new(0, &GpuBufferBinding::new(sel_buf)));
    let desc = GpuBindGroupDescriptor::new(&entries, layout);
    desc.set_label("selection_bg");
    device.create_bind_group(&desc)
}

pub struct OverlayPipelines {
    pub vertex_pipeline: GpuRenderPipeline,
    pub edge_pipeline: GpuRenderPipeline,
    pub face_pipeline: GpuRenderPipeline,
    pub selection_layout: GpuBindGroupLayout,
}

impl OverlayPipelines {
    pub fn new(
        device: &GpuDevice,
        camera_layout: &GpuBindGroupLayout,
        format: GpuTextureFormat,
        sample_count: u32,
    ) -> Result<Self, JsValue> {
        let sel_layout = make_selection_layout(device)?;

        let vertex_pipeline = build_pipeline(
            device,
            camera_layout,
            &sel_layout,
            format,
            sample_count,
            VERTEX_OVERLAY_WGSL,
            GpuPrimitiveTopology::PointList,
            &[(0u32, 12f64, GpuVertexFormat::Float32x3)],
        )?;

        let edge_pipeline = build_pipeline(
            device,
            camera_layout,
            &sel_layout,
            format,
            sample_count,
            EDGE_OVERLAY_WGSL,
            GpuPrimitiveTopology::LineList,
            &[
                (0, 12f64, GpuVertexFormat::Float32x3),
                (1, 4f64, GpuVertexFormat::Float32),
            ],
        )?;

        let face_pipeline = build_pipeline(
            device,
            camera_layout,
            &sel_layout,
            format,
            sample_count,
            FACE_OVERLAY_WGSL,
            GpuPrimitiveTopology::TriangleList,
            &[
                (0, 12f64, GpuVertexFormat::Float32x3),
                (1, 4f64, GpuVertexFormat::Float32),
            ],
        )?;

        Ok(Self {
            vertex_pipeline,
            edge_pipeline,
            face_pipeline,
            selection_layout: sel_layout,
        })
    }
}

fn build_pipeline(
    device: &GpuDevice,
    camera_layout: &GpuBindGroupLayout,
    sel_layout: &GpuBindGroupLayout,
    format: GpuTextureFormat,
    sample_count: u32,
    wgsl: &str,
    topology: GpuPrimitiveTopology,
    attributes: &[(u32, f64, GpuVertexFormat)],
) -> Result<GpuRenderPipeline, JsValue> {
    let sm = GpuShaderModuleDescriptor::new(wgsl);
    let module = device.create_shader_module(&sm);

    let vbs = Array::new();
    for &(location, stride, fmt) in attributes {
        let attrs = Array::new();
        attrs.push(&GpuVertexAttribute::new(fmt, 0f64, location));
        let vbl = GpuVertexBufferLayout::new(stride, &attrs);
        vbl.set_step_mode(GpuVertexStepMode::Vertex);
        vbs.push(&vbl);
    }

    let vs = GpuVertexState::new(&module);
    vs.set_entry_point("vs");
    vs.set_buffers(&vbs);

    let targets = Array::new();
    targets.push(&GpuColorTargetState::new(format));
    let fs = GpuFragmentState::new(&module, &targets);
    fs.set_entry_point("fs");

    let depth = GpuDepthStencilState::new(GpuTextureFormat::Depth24plus);
    depth.set_depth_write_enabled(false);
    depth.set_depth_compare(GpuCompareFunction::LessEqual);

    let bgls = Array::new();
    bgls.push(camera_layout);
    bgls.push(sel_layout);
    let pl = device.create_pipeline_layout(&GpuPipelineLayoutDescriptor::new(&bgls));

    let prim = GpuPrimitiveState::new();
    prim.set_topology(topology);

    let ms = GpuMultisampleState::new();
    ms.set_count(sample_count);

    let desc = GpuRenderPipelineDescriptor::new(&pl, &vs);
    desc.set_fragment(&fs);
    desc.set_primitive(&prim);
    desc.set_depth_stencil(&depth);
    desc.set_multisample(&ms);
    desc.set_label(&format!("overlay_{:?}", topology));

    device.create_render_pipeline(&desc)
}

fn upload_f32(
    device: &GpuDevice,
    queue: &GpuQueue,
    data: &[f32],
    label: &str,
) -> web_sys::GpuBuffer {
    let buf = device
        .create_buffer(&{
            let d = GpuBufferDescriptor::new(
                (data.len() * 4) as f64,
                gpu_buffer_usage::VERTEX | gpu_buffer_usage::COPY_DST,
            );
            d.set_label(label);
            d
        })
        .expect("create overlay buf");
    let arr = unsafe { Float32Array::view(data) };
    queue
        .write_buffer_with_u32_and_buffer_source(&buf, 0, &arr)
        .expect("write overlay buf");
    buf
}

/// Upload edge topology: an index buffer (u32 pairs) and a per-vertex edge-id (f32) buffer.
/// Positions are NOT re-uploaded here — they come from the GMesh position buffer at draw time.
pub fn upload_edge_buffers(
    gpu: &mut OverlayGpuData,
    cpu: &OverlayCpuData,
    device: &GpuDevice,
    queue: &GpuQueue,
) {
    let n = cpu.edge_pairs.len() / 2;
    if n == 0 {
        return;
    }

    let index_buf = {
        let byte_len = (cpu.edge_pairs.len() * 4) as f64;
        let d = GpuBufferDescriptor::new(
            byte_len,
            gpu_buffer_usage::INDEX | gpu_buffer_usage::COPY_DST,
        );
        d.set_label("edge_index_buf");
        let buf = device.create_buffer(&d).expect("edge index buf");
        let arr = js_sys::Uint32Array::from(cpu.edge_pairs.as_slice());
        queue
            .write_buffer_with_u32_and_buffer_source(&buf, 0, &arr)
            .expect("write edge index buf");
        buf
    };

    // Per-vertex id — two vertices per edge, both carrying the edge index.
    let mut id_data: Vec<f32> = Vec::with_capacity(n * 2);
    for e in 0..n {
        id_data.push(e as f32);
        id_data.push(e as f32);
    }

    gpu.edge_index_buf = Some(index_buf);
    gpu.edge_id_buf = Some(upload_f32(device, queue, &id_data, "edge_id"));
    gpu.edge_count = n as u32;
}

/// Upload face topology: an index buffer (u32 triangles) and a per-vertex face-id (f32) buffer.
/// Positions are NOT re-uploaded here — they come from the GMesh position buffer at draw time.
pub fn upload_face_buffers(
    gpu: &mut OverlayGpuData,
    cpu: &OverlayCpuData,
    device: &GpuDevice,
    queue: &GpuQueue,
) {
    let n = cpu.indices.len() / 3;
    if n == 0 {
        return;
    }

    // Upload the triangulated index buffer directly.
    let index_buf = {
        let byte_len = (cpu.indices.len() * 4) as f64;
        let d = GpuBufferDescriptor::new(
            byte_len,
            gpu_buffer_usage::INDEX | gpu_buffer_usage::COPY_DST,
        );
        d.set_label("face_index_buf");
        let buf = device.create_buffer(&d).expect("face index buf");
        let arr = js_sys::Uint32Array::from(cpu.indices.as_slice());
        queue
            .write_buffer_with_u32_and_buffer_source(&buf, 0, &arr)
            .expect("write face index buf");
        buf
    };

    // Per-vertex face id — one f32 per triangle vertex.
    let mut id_data: Vec<f32> = Vec::with_capacity(cpu.indices.len());
    for t in 0..n {
        let fi = cpu.tri_face_ids.get(t).copied().unwrap_or(0) as f32;
        id_data.push(fi);
        id_data.push(fi);
        id_data.push(fi);
    }

    gpu.face_index_buf = Some(index_buf);
    gpu.face_id_buf = Some(upload_f32(device, queue, &id_data, "face_id"));
    gpu.face_tri_count = n as u32;
}

/// Create the selection bitset buffer.
pub fn create_selection_buffer(device: &GpuDevice, element_count: u32, label: &str) -> GpuBuffer {
    // Align size to 16 bytes (WebGPU minimum binding size).
    let slots = element_count.max(4);
    let size = (slots as f64) * 4.0;
    let d = GpuBufferDescriptor::new(size, gpu_buffer_usage::STORAGE | gpu_buffer_usage::COPY_DST);
    d.set_label(label);
    device.create_buffer(&d).expect("selection buf")
}

/// Write the selection bitset.  Builds the full zeroed array, marks selected slots,
/// then does a single GPU write — O(element_count) CPU work, one GPU transfer.
pub fn write_selection(
    queue: &GpuQueue,
    sel_buf: &GpuBuffer,
    element_count: u32,
    selected: &[u32],
) {
    let mut data = vec![0u32; element_count as usize];
    web_sys::console::log_1(&format!("element count: {:?}", element_count).into());
    web_sys::console::log_1(&format!("selected buffer: {:?}", selected).into());
    for &idx in selected {
        if (idx as usize) < data.len() {
            data[idx as usize] = 1;
        }
    }
    let arr = js_sys::Uint32Array::from(data.as_slice());
    queue
        .write_buffer_with_u32_and_buffer_source(sel_buf, 0, &arr)
        .ok();
}

pub fn ensure_gpu_buffers(
    handle: &mut OverlayHandle,
    device: &GpuDevice,
    queue: &GpuQueue,
    sel_layout: &GpuBindGroupLayout,
) {
    let cpu = &handle.cpu;
    let gpu = &mut handle.gpu;

    if gpu.edge_count == 0 || gpu.edge_count != cpu.edge_count {
        upload_edge_buffers(gpu, cpu, device, queue);
    }

    let tri_count = (cpu.indices.len() / 3) as u32;
    if gpu.face_tri_count == 0 || gpu.face_tri_count != tri_count {
        upload_face_buffers(gpu, cpu, device, queue);
    }

    let needed = cpu.vertex_count.max(cpu.edge_count).max(cpu.face_count);
    if gpu.element_count != needed {
        let buf = create_selection_buffer(device, needed, "selection_buf");
        gpu.bind_group = Some(make_selection_bind_group(device, sel_layout, &buf));
        gpu.selection_buf = Some(buf);
        gpu.element_count = needed;
    }
}

pub fn render_overlay(
    handle: &OverlayHandle,
    pipelines: &OverlayPipelines,
    queue: &GpuQueue,
    device: &GpuDevice,
    color_view: &GpuTextureView,
    depth_view: &GpuTextureView,
    camera_bg: &GpuBindGroup,
    mesh_pos_buf: &GpuBuffer,
    vertex_count: u32,
    resolve_target: Option<&GpuTextureView>,
) -> Result<(), JsValue> {
    let sel_bg = match &handle.gpu.bind_group {
        Some(bg) => bg,
        None => return Ok(()),
    };

    let encoder =
        device.create_command_encoder_with_descriptor(&GpuCommandEncoderDescriptor::new());

    let color_att =
        GpuRenderPassColorAttachment::new(GpuLoadOp::Load, GpuStoreOp::Store, color_view);
    if let Some(rt) = resolve_target {
        color_att.set_resolve_target(rt);
    }

    let color_atts = Array::new();
    color_atts.push(&color_att);

    let depth_att = GpuRenderPassDepthStencilAttachment::new(depth_view);
    depth_att.set_depth_load_op(GpuLoadOp::Load);
    depth_att.set_depth_store_op(GpuStoreOp::Store);

    let pass_desc = GpuRenderPassDescriptor::new(&color_atts);
    pass_desc.set_depth_stencil_attachment(&depth_att);

    let pass = encoder.begin_render_pass(&pass_desc)?;
    pass.set_bind_group(0, Some(camera_bg));
    pass.set_bind_group(1, Some(sel_bg));

    pass.set_vertex_buffer(0, Some(mesh_pos_buf));

    match handle.mode {
        OverlayMode::Vertex => {
            pass.set_pipeline(&pipelines.vertex_pipeline);
            pass.draw(vertex_count);
        }
        OverlayMode::Edge => {
            if let (Some(idx_buf), Some(id_buf)) =
                (&handle.gpu.edge_index_buf, &handle.gpu.edge_id_buf)
            {
                pass.set_pipeline(&pipelines.edge_pipeline);
                // Slot 1: per-vertex edge id (f32).
                pass.set_vertex_buffer(1, Some(id_buf));
                pass.set_index_buffer_with_f64_and_f64(
                    idx_buf,
                    GpuIndexFormat::Uint32,
                    0.0,
                    (handle.cpu.edge_pairs.len() * 4) as f64,
                );
                pass.draw_indexed(handle.gpu.edge_count * 2);
            }
        }
        OverlayMode::Face => {
            if let (Some(idx_buf), Some(id_buf)) =
                (&handle.gpu.face_index_buf, &handle.gpu.face_id_buf)
            {
                pass.set_pipeline(&pipelines.face_pipeline);
                // Slot 1: per-vertex face id (f32).
                pass.set_vertex_buffer(1, Some(id_buf));
                pass.set_index_buffer_with_f64_and_f64(
                    idx_buf,
                    GpuIndexFormat::Uint32,
                    0.0,
                    (handle.cpu.indices.len() * 4) as f64,
                );
                pass.draw_indexed(handle.gpu.face_tri_count * 3);
            }
        }
    }

    pass.end();
    let cmds = Array::new();
    cmds.push(&encoder.finish());
    queue.submit(&cmds);

    Ok(())
}
