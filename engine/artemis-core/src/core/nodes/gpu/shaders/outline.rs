/// Render selected mesh into a single-channel mask texture
pub(crate) const MASK_WGSL: &str = r#"
struct Camera {
    view: mat4x4<f32>,
    proj: mat4x4<f32>,
}

@group(0) @binding(0) var<uniform> camera: Camera;
@group(1) @binding(0) var<uniform> model: mat4x4<f32>;

struct VSIn {
    @location(0) pos: vec3<f32>,
    @location(1) norm: vec3<f32>,
    @location(2) uv: vec2<f32>,
}

struct VSOut {
    @builtin(position) clip: vec4<f32>,
}

@vertex
fn vs(in: VSIn) -> VSOut {
    var out: VSOut;
    let world = model * vec4<f32>(in.pos, 1.0);
    out.clip = camera.proj * camera.view * world;
    return out;
}

@fragment
fn fs() -> @location(0) vec4<f32> {
    return vec4<f32>(1.0, 0.0, 0.0, 1.0);
}
"#;

/// JFA seed init: encode pixel coord as seed where mask=1, else sentinel (-1,-1)
/// Input: mask texture. Output: rg32float seed texture (seed_x, seed_y).
pub(crate) const JFA_INIT_WGSL: &str = r#"
@group(0) @binding(0) var mask_tex: texture_2d<f32>;
@group(0) @binding(1) var out_tex: texture_storage_2d<rg32float, write>;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(mask_tex);
    if gid.x >= dims.x || gid.y >= dims.y { return; }

    let sample = textureLoad(mask_tex, vec2<i32>(gid.xy), 0).r;
    let sentinel = vec2<f32>(-99999.0, -99999.0);
    let seed = select(sentinel, vec2<f32>(gid.xy), sample > 0.5);
    textureStore(out_tex, vec2<i32>(gid.xy), vec4<f32>(seed, 0.0, 0.0));
}
"#;

/// JFA step: for each pixel sample 9 neighbours at `step` offset, keep closest seed
pub(crate) const JFA_STEP_WGSL: &str = r#"
struct JfaParams { step: u32, _pad0: u32, _pad1: u32, _pad2: u32 }
@group(0) @binding(0) var<uniform> params: JfaParams;
@group(0) @binding(1) var in_tex: texture_2d<f32>;
@group(0) @binding(2) var out_tex: texture_storage_2d<rg32float, write>;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(in_tex);
    if gid.x >= dims.x || gid.y >= dims.y { return; }

    let s = i32(params.step);
    var best_seed = vec2<f32>(-99999.0, -99999.0);
    var best_dist = 1e38;

    for (var dy = -1; dy <= 1; dy++) {
        for (var dx = -1; dx <= 1; dx++) {
            let nx = i32(gid.x) + dx * s;
            let ny = i32(gid.y) + dy * s;
            if nx < 0 || ny < 0 || nx >= i32(dims.x) || ny >= i32(dims.y) { continue; }

            let seed = textureLoad(in_tex, vec2<i32>(nx, ny), 0).rg;
            if seed.x < -9999.0 { continue; }

            let d = distance(vec2<f32>(gid.xy), seed);
            if d < best_dist {
                best_dist = d;
                best_seed = seed;
            }
        }
    }

    textureStore(out_tex, vec2<i32>(gid.xy), vec4<f32>(best_seed, 0.0, 0.0));
}
"#;

/// Composite: draw outline where JFA distance < outline_px, skip inside-mesh pixels
pub(crate) const COMPOSITE_WGSL: &str = r#"
struct OutlineParams {
    outline_px: f32,
    viewport_width: f32,
    viewport_height: f32,
    _pad: f32,
    color: vec4<f32>,
}
@group(0) @binding(0) var<uniform> params: OutlineParams;
@group(0) @binding(1) var jfa_tex: texture_2d<f32>;
@group(0) @binding(2) var mask_tex: texture_2d<f32>;
@group(0) @binding(3) var mask_sampler: sampler;

struct VSOut { @builtin(position) clip: vec4<f32>, @location(0) uv: vec2<f32> }

@vertex
fn vs(@builtin(vertex_index) vi: u32) -> VSOut {
    var positions = array<vec2<f32>, 3>(
        vec2<f32>(-1.0, -1.0),
        vec2<f32>( 3.0, -1.0),
        vec2<f32>(-1.0,  3.0),
    );
    let p = positions[vi];
    var out: VSOut;
    out.clip = vec4<f32>(p, 0.0, 1.0);
    out.uv = p * vec2<f32>(0.5, -0.5) + 0.5;
    return out;
}

@fragment
fn fs(in: VSOut) -> @location(0) vec4<f32> {
    let px = vec2<i32>(i32(in.uv.x * params.viewport_width), i32(in.uv.y * params.viewport_height));

    // textureLoad — no sampler needed, avoids non-filterable float error on rg32float
    let seed = textureLoad(jfa_tex, px, 0).rg;
    let is_selected = textureSample(mask_tex, mask_sampler, in.uv).r;

    if is_selected > 0.5 { discard; }
    if seed.x < -9999.0 { discard; }

    let dist = distance(vec2<f32>(px), seed);
    if dist > params.outline_px { discard; }

    let alpha = 1.0 - smoothstep(params.outline_px - 1.0, params.outline_px, dist);
    return vec4<f32>(params.color.rgb, params.color.a * alpha);
}
"#;
