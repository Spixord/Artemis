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
