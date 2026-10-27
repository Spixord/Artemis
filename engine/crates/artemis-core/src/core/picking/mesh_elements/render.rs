use crate::core::nodes::render::states::overlay::error::OverlayError;
use crate::core::picking::mesh_elements::state::{OverlayHandle, OverlayMode};
use web_sys::{
    GpuBindGroup, GpuBindGroupDescriptor, GpuBindGroupEntry, GpuBindGroupLayout,
    GpuBindGroupLayoutDescriptor, GpuBindGroupLayoutEntry, GpuBlendComponent, GpuBlendFactor,
    GpuBlendOperation, GpuBlendState, GpuBuffer, GpuBufferBindingLayout, GpuBufferBindingType,
    GpuBufferDescriptor, GpuColorTargetState, GpuCommandEncoderDescriptor, GpuCompareFunction,
    GpuDepthStencilState, GpuDevice, GpuFragmentState, GpuLoadOp, GpuMultisampleState,
    GpuPipelineLayoutDescriptor, GpuPrimitiveState, GpuPrimitiveTopology, GpuQueue,
    GpuRenderPassColorAttachment, GpuRenderPassDepthStencilAttachment, GpuRenderPassDescriptor,
    GpuRenderPipeline, GpuRenderPipelineDescriptor, GpuShaderModuleDescriptor, GpuStoreOp,
    GpuTextureFormat, GpuTextureView, GpuVertexAttribute, GpuVertexBufferLayout, GpuVertexFormat,
    GpuVertexState, GpuVertexStepMode, gpu_buffer_usage, gpu_shader_stage,
};

pub fn make_selection_layout(device: &GpuDevice) -> Result<GpuBindGroupLayout, OverlayError> {
    let bind_group_entry =
        GpuBindGroupLayoutEntry::new(0, gpu_shader_stage::VERTEX | gpu_shader_stage::FRAGMENT);

    let buffer_layout = GpuBufferBindingLayout::new();
    buffer_layout.set_type(GpuBufferBindingType::ReadOnlyStorage);
    bind_group_entry.set_buffer(&buffer_layout);

    let desc = GpuBindGroupLayoutDescriptor::new(&[bind_group_entry]);
    desc.set_label("sel_layout");
    let bg_layout = device.create_bind_group_layout(&desc)?;

    Ok(bg_layout)
}

fn make_sel_bind_group(
    device: &GpuDevice,
    layout: &GpuBindGroupLayout,
    buf: &GpuBuffer,
) -> GpuBindGroup {
    let bind_group_entry = [GpuBindGroupEntry::new_with_gpu_buffer(0, buf)];

    let desc = GpuBindGroupDescriptor::new(&bind_group_entry, layout);
    desc.set_label("sel_bg");
    device.create_bind_group(&desc)
}

fn make_topo_layout(device: &GpuDevice) -> Result<GpuBindGroupLayout, OverlayError> {
    let bgls: Vec<GpuBindGroupLayoutEntry> = (0u32..3)
        .map(|i| {
            let entry = GpuBindGroupLayoutEntry::new(i, gpu_shader_stage::VERTEX);
            let bl = GpuBufferBindingLayout::new();
            bl.set_type(GpuBufferBindingType::ReadOnlyStorage);
            entry.set_buffer(&bl);
            entry
        })
        .collect();

    let desc = GpuBindGroupLayoutDescriptor::new(&bgls);
    desc.set_label("topo_layout");
    let bg_layout = device.create_bind_group_layout(&desc)?;

    Ok(bg_layout)
}

pub fn make_topo_bind_group(
    device: &GpuDevice,
    layout: &GpuBindGroupLayout,
    pos: &GpuBuffer,
    topo_a: &GpuBuffer,
    topo_b: &GpuBuffer,
) -> GpuBindGroup {
    let entries = [
        GpuBindGroupEntry::new_with_gpu_buffer(0, pos),
        GpuBindGroupEntry::new_with_gpu_buffer(1, topo_a),
        GpuBindGroupEntry::new_with_gpu_buffer(2, topo_b),
    ];

    let desc = GpuBindGroupDescriptor::new(&entries, layout);

    desc.set_label("topo_bg");
    device.create_bind_group(&desc)
}

pub struct OverlayPipelines {
    pub selection_layout: GpuBindGroupLayout,
    /// For group(2) — shared between face and edge pipelines.
    pub topo_layout: GpuBindGroupLayout,

    pub vertex_pipeline: GpuRenderPipeline,
    pub edge_pipeline: GpuRenderPipeline,
    pub face_pipeline: GpuRenderPipeline,
}

impl OverlayPipelines {
    pub fn new(
        device: &GpuDevice,
        camera_layout: &GpuBindGroupLayout,
        transform_layout: &GpuBindGroupLayout,
        format: GpuTextureFormat,
        sample_count: u32,
    ) -> Result<Self, OverlayError> {
        let sel_layout = make_selection_layout(device)?;
        let topo_layout = make_topo_layout(device)?;

        let vertex_pipeline = build_pipeline(
            device,
            &[camera_layout, transform_layout, &sel_layout, &topo_layout],
            format,
            sample_count,
            include_str!("shaders/overlay/vertex.wgsl"),
            GpuPrimitiveTopology::TriangleList,
            None,
            -2,
            true,
            GpuCompareFunction::LessEqual,
            true,
        )?;

        let edge_pipeline = build_pipeline(
            device,
            &[camera_layout, transform_layout, &sel_layout, &topo_layout],
            format,
            sample_count,
            include_str!("shaders/overlay/edge.wgsl"),
            GpuPrimitiveTopology::TriangleList,
            None,
            0,
            false,
            GpuCompareFunction::LessEqual,
            true,
        )?;

        let face_pipeline = build_pipeline(
            device,
            &[camera_layout, transform_layout, &sel_layout, &topo_layout],
            format,
            sample_count,
            include_str!("shaders/overlay/face.wgsl"),
            GpuPrimitiveTopology::TriangleList,
            None,
            -2,
            true,
            GpuCompareFunction::LessEqual,
            true,
        )?;

        Ok(Self {
            selection_layout: sel_layout,
            topo_layout,
            vertex_pipeline,
            edge_pipeline,
            face_pipeline,
        })
    }
}

fn build_pipeline(
    device: &GpuDevice,
    bind_group_layouts: &[&GpuBindGroupLayout],
    format: GpuTextureFormat,
    sample_count: u32,
    wgsl: &str,
    topology: GpuPrimitiveTopology,
    vertex_attrs: Option<&[(u32, u32, GpuVertexFormat)]>,
    depth_bias: i32,
    use_blend: bool,
    depth_compare: GpuCompareFunction,
    depth_test: bool,
) -> Result<GpuRenderPipeline, OverlayError> {
    let module = device.create_shader_module(&GpuShaderModuleDescriptor::new(wgsl));

    let vs = GpuVertexState::new(&module);
    vs.set_entry_point("vs");

    if let Some(attrs) = vertex_attrs {
        let mut vbs: Vec<js_sys::JsOption<GpuVertexBufferLayout>> = Vec::with_capacity(attrs.len());

        for &(location, stride, fmt) in attrs {
            let attr = [GpuVertexAttribute::new(fmt, 0, location)];
            let vbl = GpuVertexBufferLayout::new(stride, &attr);
            vbl.set_step_mode(GpuVertexStepMode::Vertex);

            vbs.push(js_sys::JsOption::wrap(vbl));
        }

        vs.set_buffers(&vbs);
    }

    let target = GpuColorTargetState::new(format);

    if use_blend {
        let cc = GpuBlendComponent::new();
        cc.set_src_factor(GpuBlendFactor::SrcAlpha);
        cc.set_dst_factor(GpuBlendFactor::OneMinusSrcAlpha);
        cc.set_operation(GpuBlendOperation::Add);

        let ac = GpuBlendComponent::new();
        ac.set_src_factor(GpuBlendFactor::One);
        ac.set_dst_factor(GpuBlendFactor::OneMinusSrcAlpha);
        ac.set_operation(GpuBlendOperation::Add);

        target.set_blend(&GpuBlendState::new(&ac, &cc));
    }

    let targets: Vec<js_sys::JsOption<GpuColorTargetState>> = vec![js_sys::JsOption::wrap(target)];

    let fs = GpuFragmentState::new(&module, &targets);
    fs.set_entry_point("fs");

    let depth = if depth_test {
        let d = GpuDepthStencilState::new(GpuTextureFormat::Depth24plus);
        d.set_depth_write_enabled(false);
        d.set_depth_compare(depth_compare);

        let is_triangle = topology == GpuPrimitiveTopology::TriangleList
            || topology == GpuPrimitiveTopology::TriangleStrip;

        if is_triangle {
            d.set_depth_bias(depth_bias);
            d.set_depth_bias_slope_scale(-1.0);
        }

        Some(d)
    } else {
        None
    };

    let mut bgls: Vec<js_sys::JsOption<GpuBindGroupLayout>> =
        Vec::with_capacity(bind_group_layouts.len());

    for l in bind_group_layouts {
        bgls.push(js_sys::JsOption::wrap((**l).clone()));
    }

    let pl = device.create_pipeline_layout(&GpuPipelineLayoutDescriptor::new(&bgls));

    let prim = GpuPrimitiveState::new();
    prim.set_topology(topology);

    let ms = GpuMultisampleState::new();
    ms.set_count(sample_count);

    let desc = GpuRenderPipelineDescriptor::new(&pl, &vs);
    desc.set_fragment(&fs);
    desc.set_primitive(&prim);
    desc.set_multisample(&ms);

    if let Some(d) = &depth {
        desc.set_depth_stencil(d);
    }

    let render_pipeline = device.create_render_pipeline(&desc)?;

    Ok(render_pipeline)
}

fn upload_u32_storage(
    device: &GpuDevice,
    queue: &GpuQueue,
    data: &[u32],
    label: &str,
) -> Result<GpuBuffer, OverlayError> {
    let byte_len = (data.len() * 4).max(4);
    let desc = GpuBufferDescriptor::new(
        byte_len as u32,
        gpu_buffer_usage::STORAGE | gpu_buffer_usage::COPY_DST,
    );
    desc.set_label(label);

    let buf = device.create_buffer(&desc)?;
    if !data.is_empty() {
        let arr = js_sys::Uint32Array::from(data);
        queue.write_buffer_with_u32_and_buffer_source(&buf, 0, &arr)?;
    }
    Ok(buf)
}

fn create_storage(
    device: &GpuDevice,
    byte_len: u32,
    label: &str,
) -> Result<GpuBuffer, OverlayError> {
    let desc = GpuBufferDescriptor::new(
        byte_len,
        gpu_buffer_usage::STORAGE | gpu_buffer_usage::COPY_DST,
    );
    desc.set_label(label);
    let buffer = device.create_buffer(&desc)?;

    Ok(buffer)
}

pub fn create_selection_buffer(device: &GpuDevice, element_count: u32, label: &str) -> GpuBuffer {
    let slots = element_count.max(4);
    let desc = GpuBufferDescriptor::new(
        slots * 4,
        gpu_buffer_usage::STORAGE | gpu_buffer_usage::COPY_DST,
    );
    desc.set_label(label);
    device.create_buffer(&desc).expect("selection buffer")
}

pub fn write_selection(
    queue: &GpuQueue,
    sel_buf: &GpuBuffer,
    element_count: u32,
    selected: &[u32],
) {
    let mut data = vec![0u32; element_count as usize];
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

    if gpu.placeholder_buf.is_none() {
        gpu.placeholder_buf = create_storage(device, 16, "overlay_placeholder").ok();
    }

    let tri_count = (cpu.indices.len() / 3) as u32;
    if gpu.face_tri_count != tri_count {
        gpu.face_indices_buf = upload_u32_storage(device, queue, &cpu.indices, "face_indices").ok();
        gpu.face_ids_buf = upload_u32_storage(device, queue, &cpu.tri_face_ids, "face_ids").ok();
        gpu.face_tri_count = tri_count;
    }

    if gpu.edge_count != cpu.edge_count {
        gpu.edge_pairs_buf = upload_u32_storage(device, queue, &cpu.edge_pairs, "edge_pairs").ok();
        gpu.edge_count = cpu.edge_count;
    }

    let needed = cpu.vertex_count.max(cpu.edge_count).max(cpu.face_count);
    if gpu.element_count != needed {
        let buf = create_selection_buffer(device, needed, "sel_buf");
        gpu.bind_group = Some(make_sel_bind_group(device, sel_layout, &buf));
        gpu.selection_buf = Some(buf);
        gpu.element_count = needed;
    }

    if gpu.zero_sel_buf.is_none() {
        let buf = create_selection_buffer(device, 4, "zero_sel_buf");
        gpu.zero_bind_group = Some(make_sel_bind_group(device, sel_layout, &buf));
        gpu.zero_sel_buf = Some(buf);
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
    transform_bg: &GpuBindGroup,
    object_index: u32,
    pos_buf: &GpuBuffer,
    vertex_count: u32,
    resolve_target: Option<&GpuTextureView>,
) -> Result<(), OverlayError> {
    let sel_bg = match &handle.gpu.bind_group {
        Some(bg) => bg,
        None => return Ok(()),
    };

    let encoder =
        device.create_command_encoder_with_descriptor(&GpuCommandEncoderDescriptor::new());

    let color_att = GpuRenderPassColorAttachment::new_with_gpu_texture_view(
        GpuLoadOp::Load,
        GpuStoreOp::Store,
        color_view,
    );
    if let Some(rt) = resolve_target {
        color_att.set_resolve_target_gpu_texture_view(rt);
    }
    let color_attrs: [js_sys::JsOption<GpuRenderPassColorAttachment>; 1] =
        [js_sys::JsOption::wrap(color_att)];

    let depth_att = GpuRenderPassDepthStencilAttachment::new_with_gpu_texture_view(depth_view);
    depth_att.set_depth_load_op(GpuLoadOp::Load);
    depth_att.set_depth_store_op(GpuStoreOp::Store);

    let pass_desc = GpuRenderPassDescriptor::new(&color_attrs);
    pass_desc.set_depth_stencil_attachment(&depth_att);

    let pass = encoder.begin_render_pass(&pass_desc)?;
    pass.set_bind_group(0, Some(camera_bg));
    pass.set_bind_group(1, Some(transform_bg));

    match handle.mode {
        OverlayMode::Vertex => {
            // edges first
            if let (Some(ep), Some(ph), Some(zero_bg)) = (
                handle.gpu.edge_pairs_buf.as_ref(),
                handle.gpu.placeholder_buf.as_ref(),
                handle.gpu.zero_bind_group.as_ref(),
            ) {
                let topo_bg = make_topo_bind_group(device, &pipelines.topo_layout, pos_buf, ep, ph);
                pass.set_pipeline(&pipelines.edge_pipeline);
                pass.set_bind_group(2, Some(zero_bg));
                pass.set_bind_group(3, Some(&topo_bg));
                pass.draw(handle.gpu.edge_count * 6);
            }

            if let Some(ph) = &handle.gpu.placeholder_buf {
                let topo_bg = make_topo_bind_group(device, &pipelines.topo_layout, pos_buf, ph, ph);
                pass.set_pipeline(&pipelines.vertex_pipeline);
                pass.set_bind_group(2, Some(sel_bg));
                pass.set_bind_group(3, Some(&topo_bg));

                pass.draw_with_instance_count_and_first_vertex_and_first_instance(
                    vertex_count * 6,
                    1,
                    0,
                    object_index,
                );
            }
        }

        OverlayMode::Edge => {
            if let (Some(ep), Some(ph)) = (&handle.gpu.edge_pairs_buf, &handle.gpu.placeholder_buf)
            {
                let topo_bg = make_topo_bind_group(device, &pipelines.topo_layout, pos_buf, ep, ph);
                pass.set_pipeline(&pipelines.edge_pipeline);
                pass.set_bind_group(2, Some(sel_bg));
                pass.set_bind_group(3, Some(&topo_bg));

                pass.draw_with_instance_count_and_first_vertex_and_first_instance(
                    handle.gpu.edge_count * 6,
                    1,
                    0,
                    object_index,
                );
            }
        }

        OverlayMode::Face => {
            // Sub-draw 1: face fills
            if let (Some(fi), Some(fid)) = (&handle.gpu.face_indices_buf, &handle.gpu.face_ids_buf)
            {
                let topo_bg =
                    make_topo_bind_group(device, &pipelines.topo_layout, pos_buf, fi, fid);
                pass.set_pipeline(&pipelines.face_pipeline);
                pass.set_bind_group(2, Some(sel_bg));
                pass.set_bind_group(3, Some(&topo_bg));

                pass.draw(handle.gpu.face_tri_count * 3);
            }

            if let (Some(ep), Some(ph), Some(zero_bg)) = (
                handle.gpu.edge_pairs_buf.as_ref(),
                handle.gpu.placeholder_buf.as_ref(),
                handle.gpu.zero_bind_group.as_ref(),
            ) {
                let topo_bg = make_topo_bind_group(device, &pipelines.topo_layout, pos_buf, ep, ph);
                pass.set_pipeline(&pipelines.edge_pipeline);
                pass.set_bind_group(2, Some(zero_bg)); // edges always dark in face mode
                pass.set_bind_group(3, Some(&topo_bg));

                pass.draw(handle.gpu.edge_count * 6);
            }
        }
    }

    pass.end();

    let command_buffers = encoder.finish();
    queue.submit(&[command_buffers]);

    Ok(())
}
