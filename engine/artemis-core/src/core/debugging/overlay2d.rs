use js_sys::Array;
use serde::{Deserialize, Serialize};
use wasm_bindgen::JsValue;
use web_sys::{
    GpuBuffer, GpuBufferDescriptor, GpuColorTargetState, GpuCommandEncoderDescriptor, GpuDevice,
    GpuFragmentState, GpuLoadOp, GpuMultisampleState, GpuPipelineLayoutDescriptor,
    GpuPrimitiveState, GpuPrimitiveTopology, GpuQueue, GpuRenderPassColorAttachment,
    GpuRenderPassDescriptor, GpuRenderPipeline, GpuRenderPipelineDescriptor,
    GpuShaderModuleDescriptor, GpuStoreOp, GpuTextureFormat, GpuTextureView, GpuVertexAttribute,
    GpuVertexBufferLayout, GpuVertexFormat, GpuVertexState, GpuVertexStepMode, gpu_buffer_usage,
};

// Each vertex: [x_ndc, y_ndc, r, g, b, a] — all f32
const FLOATS_PER_VERTEX: usize = 6;
const BYTES_PER_VERTEX: usize = FLOATS_PER_VERTEX * 4;
const MAX_VERTICES: usize = 4096;

const WGSL: &str = r#"
struct VIn {
    @location(0) pos   : vec2<f32>,
    @location(1) color : vec4<f32>,
};
struct VOut {
    @builtin(position) pos   : vec4<f32>,
    @location(0)       color : vec4<f32>,
};
@vertex
fn vs(in: VIn) -> VOut {
    var out: VOut;
    out.pos   = vec4<f32>(in.pos, 0.0, 1.0);
    out.color = in.color;
    return out;
}
@fragment
fn fs(in: VOut) -> @location(0) vec4<f32> {
    return in.color;
}
"#;

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct DebugColor {
    pub r: f32,
    pub g: f32,
    pub b: f32,
    pub a: f32,
}

impl DebugColor {
    pub const RED: Self = Self {
        r: 1.0,
        g: 0.0,
        b: 0.0,
        a: 1.0,
    };
    pub const GREEN: Self = Self {
        r: 0.0,
        g: 1.0,
        b: 0.0,
        a: 1.0,
    };
    pub const BLUE: Self = Self {
        r: 0.0,
        g: 0.4,
        b: 1.0,
        a: 1.0,
    };
    pub const YELLOW: Self = Self {
        r: 1.0,
        g: 1.0,
        b: 0.0,
        a: 1.0,
    };
    pub const WHITE: Self = Self {
        r: 1.0,
        g: 1.0,
        b: 1.0,
        a: 0.8,
    };
}

/// CPU-side draw list. Push primitives here; flushed to GPU each frame.
pub struct DrawList {
    vertices: Vec<f32>,
}

impl DrawList {
    pub fn new() -> Self {
        Self {
            vertices: Vec::with_capacity(MAX_VERTICES * FLOATS_PER_VERTEX),
        }
    }

    pub fn clear(&mut self) {
        self.vertices.clear();
    }

    pub fn is_empty(&self) -> bool {
        self.vertices.is_empty()
    }

    fn push_vertex(&mut self, x: f32, y: f32, c: DebugColor) {
        if self.vertices.len() / FLOATS_PER_VERTEX >= MAX_VERTICES {
            return;
        }
        self.vertices.extend_from_slice(&[x, y, c.r, c.g, c.b, c.a]);
    }

    fn push_line(&mut self, x0: f32, y0: f32, x1: f32, y1: f32, c: DebugColor) {
        self.push_vertex(x0, y0, c);
        self.push_vertex(x1, y1, c);
    }

    /// Canvas-pixel rect [x0,y0,x1,y1] → NDC lines. needs canvas_w/h for conversion.
    pub fn push_rect_px(
        &mut self,
        x0: u32,
        y0: u32,
        x1: u32,
        y1: u32,
        cw: u32,
        ch: u32,
        color: DebugColor,
    ) {
        let to_ndc = |px: u32, py: u32| -> (f32, f32) {
            (
                (px as f32 / cw as f32) * 2.0 - 1.0,
                -(py as f32 / ch as f32) * 2.0 + 1.0,
            )
        };
        let (ax, ay) = to_ndc(x0, y0);
        let (bx, by) = to_ndc(x1, y0);
        let (cx, cy) = to_ndc(x1, y1);
        let (dx, dy) = to_ndc(x0, y1);
        self.push_line(ax, ay, bx, by, color);
        self.push_line(bx, by, cx, cy, color);
        self.push_line(cx, cy, dx, dy, color);
        self.push_line(dx, dy, ax, ay, color);
    }

    /// NDC line directly.
    pub fn push_line_ndc(&mut self, x0: f32, y0: f32, x1: f32, y1: f32, color: DebugColor) {
        self.push_line(x0, y0, x1, y1, color);
    }

    /// Crosshair at canvas pixel.
    pub fn push_crosshair_px(
        &mut self,
        px: u32,
        py: u32,
        cw: u32,
        ch: u32,
        size_px: u32,
        color: DebugColor,
    ) {
        let s = size_px as f32;
        let nx = (px as f32 / cw as f32) * 2.0 - 1.0;
        let ny = -(py as f32 / ch as f32) * 2.0 + 1.0;
        let dx = s / cw as f32;
        let dy = s / ch as f32;
        self.push_line(nx - dx, ny, nx + dx, ny, color);
        self.push_line(nx, ny - dy, nx, ny + dy, color);
    }

    pub fn vertex_count(&self) -> u32 {
        (self.vertices.len() / FLOATS_PER_VERTEX) as u32
    }

    pub fn as_bytes(&self) -> &[u8] {
        unsafe {
            std::slice::from_raw_parts(self.vertices.as_ptr() as *const u8, self.vertices.len() * 4)
        }
    }
}

pub struct Overlay2dPass {
    pipeline: GpuRenderPipeline,
    vertex_buf: GpuBuffer,
    buf_capacity_bytes: u64,
}

impl Overlay2dPass {
    pub fn new(device: &GpuDevice, swapchain_format: GpuTextureFormat) -> Result<Self, JsValue> {
        let sm = device.create_shader_module(&GpuShaderModuleDescriptor::new(WGSL));

        let vs = GpuVertexState::new(&sm);
        vs.set_entry_point("vs");

        let attrs = Array::new();
        // location(0): pos xy
        let a0 = GpuVertexAttribute::new(GpuVertexFormat::Float32x2, 0.0, 0);
        attrs.push(&a0);
        // location(1): color rgba
        let a1 = GpuVertexAttribute::new(GpuVertexFormat::Float32x4, 8.0, 1);
        attrs.push(&a1);

        let vbl = GpuVertexBufferLayout::new(BYTES_PER_VERTEX as f64, &attrs);
        vbl.set_step_mode(GpuVertexStepMode::Vertex);

        let vbls = Array::new();
        vbls.push(&vbl);
        vs.set_buffers(&vbls);

        let targets = Array::new();
        let ct = GpuColorTargetState::new(swapchain_format);
        // alpha blending so debug overlay doesn't fully obscure scene
        let bs = web_sys::GpuBlendState::new(
            &{
                let c = web_sys::GpuBlendComponent::new();
                c.set_src_factor(web_sys::GpuBlendFactor::SrcAlpha);
                c.set_dst_factor(web_sys::GpuBlendFactor::OneMinusSrcAlpha);
                c.set_operation(web_sys::GpuBlendOperation::Add);
                c
            },
            &{
                let a = web_sys::GpuBlendComponent::new();
                a.set_src_factor(web_sys::GpuBlendFactor::One);
                a.set_dst_factor(web_sys::GpuBlendFactor::OneMinusSrcAlpha);
                a.set_operation(web_sys::GpuBlendOperation::Add);
                a
            },
        );
        ct.set_blend(&bs);
        targets.push(&ct);

        let fs = GpuFragmentState::new(&sm, &targets);
        fs.set_entry_point("fs");

        let prim = GpuPrimitiveState::new();
        prim.set_topology(GpuPrimitiveTopology::LineList);

        let pl = device.create_pipeline_layout(&GpuPipelineLayoutDescriptor::new(&Array::new()));

        let ms = GpuMultisampleState::new();
        ms.set_count(1);

        let desc = GpuRenderPipelineDescriptor::new(&pl, &vs);
        desc.set_fragment(&fs);
        desc.set_primitive(&prim);
        desc.set_multisample(&ms);
        desc.set_label("debug_overlay2d");

        let pipeline = device.create_render_pipeline(&desc)?;

        let buf_capacity_bytes = (MAX_VERTICES * BYTES_PER_VERTEX) as u64;
        let bd = GpuBufferDescriptor::new(
            buf_capacity_bytes as f64,
            gpu_buffer_usage::VERTEX | gpu_buffer_usage::COPY_DST,
        );
        bd.set_label("debug_overlay2d_vbuf");
        let vertex_buf = device.create_buffer(&bd)?;

        Ok(Self {
            pipeline,
            vertex_buf,
            buf_capacity_bytes,
        })
    }

    /// Upload draw list and render onto swap_view. No-op if draw list empty.
    pub fn render(
        &self,
        device: &GpuDevice,
        queue: &GpuQueue,
        swap_view: &GpuTextureView,
        swapchain_format: GpuTextureFormat,
        draw_list: &DrawList,
    ) -> Result<(), JsValue> {
        let vc = draw_list.vertex_count();
        if vc == 0 {
            return Ok(());
        }

        let bytes = draw_list.as_bytes();
        let upload_size = bytes.len().min(self.buf_capacity_bytes as usize);

        queue.write_buffer_with_f64_and_u8_array(
            &self.vertex_buf,
            0.0,
            &js_sys::Uint8Array::from(&bytes[..upload_size]),
        )?;

        let encoder =
            device.create_command_encoder_with_descriptor(&GpuCommandEncoderDescriptor::new());

        let att = GpuRenderPassColorAttachment::new(GpuLoadOp::Load, GpuStoreOp::Store, swap_view);
        let atts = Array::new();
        atts.push(&att);

        let pass = encoder.begin_render_pass(&GpuRenderPassDescriptor::new(&atts))?;
        pass.set_pipeline(&self.pipeline);
        pass.set_vertex_buffer(0, Some(&self.vertex_buf));
        pass.draw(vc.min(MAX_VERTICES as u32));
        pass.end();

        let cmds = Array::new();
        cmds.push(&encoder.finish());
        queue.submit(&cmds);

        Ok(())
    }
}
