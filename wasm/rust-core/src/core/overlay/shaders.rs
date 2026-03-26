pub const VERTEX_OVERLAY_WGSL: &str = r#"
struct Camera {
    view : mat4x4<f32>,
    proj : mat4x4<f32>,
};
@group(0) @binding(0) var<uniform>       camera    : Camera;
@group(1) @binding(0) var<storage, read> selection : array<u32>;
@group(2) @binding(0) var<storage, read> positions : array<f32>;
@group(2) @binding(1) var<storage, read> _unused   : array<u32>;
@group(2) @binding(2) var<storage, read> _unused2  : array<u32>;

const POINT_RADIUS : f32 = 1.0;

// Two-triangle quad corners in [-1,1] square, CCW winding.
// corner_idx 0-5 maps to the 6 vertices of 2 triangles covering the quad.
fn quad_offset(corner: u32) -> vec2<f32> {
    switch corner {
        case 0u: { return vec2<f32>(-1.0, -1.0); }
        case 1u: { return vec2<f32>( 1.0, -1.0); }
        case 2u: { return vec2<f32>(-1.0,  1.0); }
        case 3u: { return vec2<f32>(-1.0,  1.0); }
        case 4u: { return vec2<f32>( 1.0, -1.0); }
        default: { return vec2<f32>( 1.0,  1.0); } // case 5
    }
}

struct VOut {
    @builtin(position) pos      : vec4<f32>,
    @location(0)       uv       : vec2<f32>,  // [-1,1] within the quad
    @location(1)       selected : f32,
};

@vertex
fn vs(@builtin(vertex_index) inv : u32) -> VOut {
    let point_idx  = inv / 6u;
    let corner_idx = inv % 6u;

    let b     = point_idx * 3u;
    let world = vec3<f32>(positions[b], positions[b + 1u], positions[b + 2u]);

    // Project to clip space.
    let clip = camera.proj * camera.view * vec4<f32>(world, 1.0);

    // Billboard offset in clip space.
    // Divide POINT_RADIUS by clip.w to get a constant screen-pixel size.
    let corner = quad_offset(corner_idx);

    let offset_ndc = corner * POINT_RADIUS;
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
    // Discard fragments outside the circle.
    if dot(in.uv, in.uv) > 1.0 { discard; }

    // Thin dark ring for unselected, solid orange for selected.
    let ring      = dot(in.uv, in.uv) > 0.5;
    let dark      = vec4<f32>(0.098, 0.098, 0.098, 1.0);
    let orange    = vec4<f32>(1.0, 0.5, 0.0, 1.0);
    let inner_col = select(dark, orange, in.selected > 0.5);

    return select(inner_col, dark, ring && in.selected < 0.5);
}
"#;

pub const EDGE_OVERLAY_WGSL: &str = r#"
struct Camera {
    view : mat4x4<f32>,
    proj : mat4x4<f32>,
};
@group(0) @binding(0) var<uniform>       camera     : Camera;
@group(1) @binding(0) var<storage, read> selection  : array<u32>;
@group(2) @binding(0) var<storage, read> positions  : array<f32>;
@group(2) @binding(1) var<storage, read> edge_pairs : array<u32>;
@group(2) @binding(2) var<storage, read> _unused    : array<u32>;

struct VOut {
    @builtin(position) pos      : vec4<f32>,
    @location(0) @interpolate(flat) selected : u32,
};

@vertex
fn vs(@builtin(vertex_index) inv : u32) -> VOut {
    let edge_id = inv / 2u;
    let vi      = edge_pairs[inv];
    let b       = vi * 3u;
    let world   = vec3<f32>(positions[b], positions[b + 1u], positions[b + 2u]);

    let is_sel  = edge_id < arrayLength(&selection) && selection[edge_id] != 0u;

    var out : VOut;
    out.pos      = camera.proj * camera.view * vec4<f32>(world, 1.0);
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
