pub const VERTEX_OVERLAY_WGSL: &str = r#"
struct Camera {
    view : mat4x4<f32>,
    proj : mat4x4<f32>,
    viewport_size : vec2<f32>,
    _pad : vec2<f32>,
};
@group(0) @binding(0) var<uniform>       camera    : Camera;
@group(1) @binding(0) var<storage, read> selection : array<u32>;
@group(2) @binding(0) var<storage, read> positions : array<f32>;
@group(2) @binding(1) var<storage, read> _unused   : array<u32>;
@group(2) @binding(2) var<storage, read> _unused2  : array<u32>;

const POINT_RADIUS_PX : f32 = 2.0;

fn quad_offset(corner: u32) -> vec2<f32> {
    switch corner {
        case 0u: { return vec2<f32>(-1.0, -1.0); }
        case 1u: { return vec2<f32>( 1.0, -1.0); }
        case 2u: { return vec2<f32>(-1.0,  1.0); }
        case 3u: { return vec2<f32>(-1.0,  1.0); }
        case 4u: { return vec2<f32>( 1.0, -1.0); }
        default: { return vec2<f32>( 1.0,  1.0); }
    }
}

struct VOut {
    @builtin(position) pos      : vec4<f32>,
    @location(0)       uv       : vec2<f32>,
    @location(1)       selected : f32,
};

@vertex
fn vs(@builtin(vertex_index) inv : u32) -> VOut {
    let point_idx  = inv / 6u;
    let corner_idx = inv % 6u;

    let b     = point_idx * 3u;
    let world = vec3<f32>(positions[b], positions[b + 1u], positions[b + 2u]);

    let clip = camera.proj * camera.view * vec4<f32>(world, 1.0);
    let corner = quad_offset(corner_idx);

    let offset_ndc = corner * (POINT_RADIUS_PX * 2.0 / camera.viewport_size);
    let offset_clip = offset_ndc * clip.w;

    let is_sel = point_idx < arrayLength(&selection) && selection[point_idx] != 0u;

    var out : VOut;
    out.pos = vec4<f32>(clip.xy + offset_clip, clip.z, clip.w);
    out.uv = corner;
    out.selected = select(0.0, 1.0, is_sel);
    return out;
}

@fragment
fn fs(in : VOut) -> @location(0) vec4<f32> {
    if dot(in.uv, in.uv) > 1.0 { discard; }

    let dark   = vec4<f32>(0.098, 0.098, 0.098, 1.0);
    let orange = vec4<f32>(0.9, 0.9, 0.9, 1.0);

    return select(dark, orange, in.selected > 0.5);
}
"#;

pub const EDGE_OVERLAY_WGSL: &str = r#"
struct Camera {
    view : mat4x4<f32>,
    proj : mat4x4<f32>,
    viewport_size : vec2<f32>,
    _pad : vec2<f32>,
};

@group(0) @binding(0) var<uniform>       camera     : Camera;
@group(1) @binding(0) var<storage, read> selection  : array<u32>;
@group(2) @binding(0) var<storage, read> positions  : array<f32>;
@group(2) @binding(1) var<storage, read> edge_pairs : array<u32>;
@group(2) @binding(2) var<storage, read> _unused    : array<u32>;

const EDGE_HALF_WIDTH_PX : f32 = 0.5;

struct VOut {
    @builtin(position) pos      : vec4<f32>,
    @location(0) @interpolate(flat) selected : u32,
};

@vertex
fn vs(@builtin(vertex_index) inv : u32) -> VOut {
    let edge_id  = inv / 6u;
    let corner   = inv % 6u;

    let is_b     = corner == 1u || corner == 4u || corner == 5u;
    let pos_side = select(-1.0, 1.0, corner == 2u || corner == 3u || corner == 5u);

    let vi_a = edge_pairs[edge_id * 2u];
    let vi_b = edge_pairs[edge_id * 2u + 1u];

    let b_a   = vi_a * 3u;
    let pos_a = vec3<f32>(positions[b_a], positions[b_a + 1u], positions[b_a + 2u]);
    let clip_a = camera.proj * camera.view * vec4<f32>(pos_a, 1.0);

    let b_b   = vi_b * 3u;
    let pos_b = vec3<f32>(positions[b_b], positions[b_b + 1u], positions[b_b + 2u]);
    let clip_b = camera.proj * camera.view * vec4<f32>(pos_b, 1.0);

    let ndc_a = clip_a.xy / clip_a.w;
    let ndc_b = clip_b.xy / clip_b.w;

    let px_a = ndc_a * camera.viewport_size * 0.5;
    let px_b = ndc_b * camera.viewport_size * 0.5;

    var dir_px = px_b - px_a;
    let dlen = length(dir_px);
    if dlen < 0.0001 {
        dir_px = vec2<f32>(1.0, 0.0);
    } else {
        dir_px = dir_px / dlen;
    }

    let perp_px = vec2<f32>(-dir_px.y, dir_px.x);
    let offset_ndc = perp_px * pos_side * (EDGE_HALF_WIDTH_PX * 2.0 / camera.viewport_size);

    let clip = select(clip_a, clip_b, is_b);
    let is_sel = edge_id < arrayLength(&selection) && selection[edge_id] != 0u;

    var out : VOut;
    out.pos = vec4<f32>(clip.xy + offset_ndc * clip.w, clip.zw);
    out.selected = select(0u, 1u, is_sel);
    return out;
}

@fragment
fn fs(in : VOut) -> @location(0) vec4<f32> {
    let col = select(
        vec3<f32>(0.098, 0.098, 0.098),
        vec3<f32>(0.9, 0.9, 0.9),
        in.selected == 1u
    );
    return vec4<f32>(col, 1.0);
}
"#;

pub const FACE_OVERLAY_WGSL: &str = r#"
struct Camera {
    view : mat4x4<f32>,
    proj : mat4x4<f32>,
};
@group(0) @binding(0) var<uniform>       camera       : Camera;
@group(1) @binding(0) var<storage, read> selection    : array<u32>;
@group(2) @binding(0) var<storage, read> positions    : array<f32>;
@group(2) @binding(1) var<storage, read> face_indices : array<u32>;
@group(2) @binding(2) var<storage, read> face_ids     : array<u32>;

struct VOut {
    @builtin(position) pos      : vec4<f32>,
    @location(0)       selected : f32,
};

@vertex
fn vs(@builtin(vertex_index) inv : u32) -> VOut {
    let vi      = face_indices[inv];
    let b       = vi * 3u;
    let world   = vec3<f32>(positions[b], positions[b + 1u], positions[b + 2u]);

    let tri_idx = inv / 3u;
    let face_id = face_ids[tri_idx];
    let is_sel  = face_id < arrayLength(&selection) && selection[face_id] != 0u;

    var out : VOut;
    out.pos      = camera.proj * camera.view * vec4<f32>(world, 1.0);
    out.selected = select(0.0, 1.0, is_sel);
    return out;
}

@fragment
fn fs(in : VOut) -> @location(0) vec4<f32> {
    if in.selected > 0.5 {
        return vec4<f32>(0.4, 0.631, 1.0, 0.75);
    }
    return vec4<f32>(0.0, 0.0, 0.0, 0.0);
}
"#;
