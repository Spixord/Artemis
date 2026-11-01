struct OutlineParams {
    outline_px: f32,
    _pad0: f32,
    _pad1: f32,
    _pad2: f32,

    color: vec4<f32>,
};

@group(0) @binding(0)
var<uniform> params: OutlineParams;

@group(0) @binding(1)
var mask_tex: texture_2d<f32>;

@vertex
fn vs(
    @builtin(vertex_index) vertex_index: u32
) -> @builtin(position) vec4<f32> {
    var positions = array<vec2<f32>, 3>(
        vec2<f32>(-1.0, -1.0),
        vec2<f32>(3.0, -1.0),
        vec2<f32>(-1.0, 3.0)
    );

    return vec4<f32>(positions[vertex_index], 0.0, 1.0);
}

@fragment
fn fs(
    @builtin(position) frag_position: vec4<f32>
) -> @location(0) vec4<f32> {
    let radius = clamp(params.outline_px, 0.0, 16.0);
    if radius <= 0.0 { discard; }

    let px = vec2<i32>(frag_position.xy);
    let dims = vec2<i32>(textureDimensions(mask_tex));
    if any(px < vec2<i32>(0)) || any(px >= dims) { discard; }

    let c0 = textureLoad(mask_tex, px, 0).r;
    if c0 > 0.99 { discard; }

    let ri = i32(ceil(radius)) + 1;
    let reach = radius + 1.0;
    let reach2 = reach * reach;

    var best = 1e9;

    for (var dy = -ri; dy <= ri; dy++) {
        for (var dx = -ri; dx <= ri; dx++) {
            let d2 = f32(dx * dx + dy * dy);
            if d2 > reach2 { continue; }

            let d = sqrt(d2);
            // Closest this pixel could place the edge; skip if it can't improve.
            if d - 0.5 >= best { continue; }

            let p = px + vec2<i32>(dx, dy);
            if any(p < vec2<i32>(0)) || any(p >= dims) { continue; }

            let c = textureLoad(mask_tex, p, 0).r;
            if c > 0.01 {
                // Sub-pixel distance from this fragment to the object's edge.
                best = min(best, max(d + 0.5 - c, 0.0));
            }
        }
    }

    if best > radius + 0.5 { discard; }

    // Linear 1px AA ramp at the outer edge, and don't repaint the covered
    // part of edge pixels (the object is already drawn there).
    let alpha = clamp(radius + 0.5 - best, 0.0, 1.0) * (1.0 - c0) * params.color.a;

    return vec4<f32>(params.color.rgb * alpha, alpha);
}
