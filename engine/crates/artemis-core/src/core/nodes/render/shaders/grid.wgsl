struct GridUniforms {
    inv_view_proj: mat4x4<f32>,
    show_grid: u32,
    scale: f32,
    line_width: f32,
    _pad: f32,
};

@group(0) @binding(0)
var<uniform> u: GridUniforms;

struct VsOut {
    @builtin(position) clip_pos: vec4<f32>,
    @location(0) ndc: vec2<f32>,
};

@vertex
fn vs(@builtin(vertex_index) vid: u32) -> VsOut {
    var xy = array<vec2<f32>, 3>(
        vec2(-1.0, -3.0),
        vec2( 3.0,  1.0),
        vec2(-1.0,  1.0),
    );
    var out: VsOut;
    out.clip_pos = vec4<f32>(xy[vid], 1.0, 1.0);
    out.ndc = xy[vid];
    return out;
}

fn grid_line(uv: vec2<f32>, lw: f32) -> f32 {
    let ddx = dpdx(uv);
    let ddy = dpdy(uv);

    let uvDeriv = vec2<f32>(length(vec2(ddx.x, ddy.x)), length(vec2(ddx.y, ddy.y)));

    let drawWidth = clamp(vec2<f32>(lw), uvDeriv, vec2<f32>(0.5));

    let lineAA = uvDeriv * 1.5;
    let gridUV = abs(fract(uv) * 2.0 - 1.0);

    var g = smoothstep(drawWidth + lineAA, drawWidth - lineAA, gridUV);

    g = g * clamp(vec2<f32>(lw) / drawWidth, vec2<f32>(0.0), vec2<f32>(1.0));

    g = mix(g, vec2<f32>(lw), clamp(uvDeriv * 2.0 - 1.0, vec2<f32>(0.0), vec2<f32>(1.0)));
    return mix(g.x, 1.0, g.y);
}

@fragment
fn fs(in: VsOut) -> @location(0) vec4<f32> {
    let near_h = u.inv_view_proj * vec4<f32>(in.ndc, 0.0, 1.0);
    let far_h  = u.inv_view_proj * vec4<f32>(in.ndc, 1.0, 1.0);
    let near_w = near_h.xyz / near_h.w;
    let far_w  = far_h.xyz  / far_h.w;

    let dir   = far_w - near_w;
    let valid = abs(dir.y) > 1e-6;
    let t     = select(0.0, -near_w.y / dir.y, valid);
    let hit   = near_w + t * dir;

    let uv = hit.xz / u.scale;
    let g  = grid_line(uv, u.line_width);

    // Fade out at grazing angles, where precision and derivatives break down.
    let graze        = abs(normalize(dir).y);
    let horizon_fade = smoothstep(0.02, 0.15, graze);

    // Fade out once cells approach pixel size, which is what causes the moire.
    let cell_px      = max(
        length(vec2<f32>(dpdx(uv.x), dpdy(uv.x))),
        length(vec2<f32>(dpdx(uv.y), dpdy(uv.y))),
    );
    let density_fade = 1.0 - smoothstep(0.1, 0.3, cell_px);

    let ray_hits_plane = f32(valid && t > 0.0);
    let grid_on        = f32(u.show_grid != 0u);

    let grid_intensity = g * horizon_fade * density_fade * ray_hits_plane * grid_on;

    let color = vec3<f32>(0.47 * grid_intensity);
    return vec4<f32>(color, grid_intensity);
}
