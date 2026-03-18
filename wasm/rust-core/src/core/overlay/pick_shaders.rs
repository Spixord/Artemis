pub const FACE_PICK_WGSL: &str = r#"
struct RayParams {
    origin    : vec3<f32>,
    threshold : f32,
    direction : vec3<f32>,
    prim_count: u32,
    inv_dir   : vec3<f32>,
    _pad      : u32,
};

@group(0) @binding(0) var<uniform>             ray_params : RayParams;
@group(0) @binding(1) var<storage, read>       positions  : array<f32>;
@group(0) @binding(2) var<storage, read>       tri_indices: array<u32>;
@group(0) @binding(3) var<storage, read>       face_ids   : array<u32>;
@group(0) @binding(4) var<storage, read_write> result     : array<atomic<u32>>;

var<workgroup> wg_best_t  : array<atomic<u32>, 64>;
var<workgroup> wg_best_id : array<u32, 64>;

fn load_vert(vi: u32) -> vec3<f32> {
    let b = vi * 3u;
    return vec3<f32>(positions[b], positions[b + 1u], positions[b + 2u]);
}

/// Returns bitcast<u32>(t) on hit, 0xFFFFFFFFu on miss.
fn moller_trumbore(tri: u32) -> u32 {
    let ia = tri_indices[tri * 3u];
    let ib = tri_indices[tri * 3u + 1u];
    let ic = tri_indices[tri * 3u + 2u];

    let va = load_vert(ia);
    let vb = load_vert(ib);
    let vc = load_vert(ic);

    let origin = ray_params.origin;
    let dir    = ray_params.direction;

    let e1  = vb - va;
    let e2  = vc - va;
    let h   = cross(dir, e2);
    let det = dot(e1, h);
    if abs(det) < 1e-8 { return 0xFFFFFFFFu; }

    let inv = 1.0 / det;
    let s   = origin - va;
    let u   = inv * dot(s, h);
    if u < 0.0 || u > 1.0 { return 0xFFFFFFFFu; }

    let q = cross(s, e1);
    let v = inv * dot(dir, q);
    if v < 0.0 || (u + v) > 1.0 { return 0xFFFFFFFFu; }

    let t = inv * dot(e2, q);
    if t < 1e-6 { return 0xFFFFFFFFu; }

    return bitcast<u32>(t);
}

@compute @workgroup_size(64)
fn main(@builtin(local_invocation_id) lid: vec3<u32>) {
    let lane       = lid.x;
    let tri_count  = ray_params.prim_count;

    // Initialise workgroup slots
    atomicStore(&wg_best_t[lane], 0xFFFFFFFFu);
    wg_best_id[lane] = 0xFFFFFFFFu;
    workgroupBarrier();

    // Each thread covers every 64th triangle
    var tri = lane;
    loop {
        if tri >= tri_count { break; }
        let t_enc = moller_trumbore(tri);
        if t_enc < atomicLoad(&wg_best_t[lane]) {
            atomicStore(&wg_best_t[lane], t_enc);
            // Resolve tri → face id
            if tri < arrayLength(&face_ids) {
                wg_best_id[lane] = face_ids[tri];
            } else {
                wg_best_id[lane] = tri;
            }
        }
        tri = tri + 64u;
    }
    workgroupBarrier();

    // Lane 0 reduces across all 64 slots
    if lane == 0u {
        var best_t  : u32 = 0xFFFFFFFFu;
        var best_id : u32 = 0xFFFFFFFFu;
        for (var i = 0u; i < 64u; i = i + 1u) {
            let t = atomicLoad(&wg_best_t[i]);
            if t < best_t {
                best_t  = t;
                best_id = wg_best_id[i];
            }
        }
        if best_t != 0xFFFFFFFFu {
            atomicMin(&result[0], best_id);
            atomicMin(&result[1], best_t);
        }
    }
}
"#;

// EDGE PICK — ray-segment distance over all edges
pub const EDGE_PICK_WGSL: &str = r#"
struct RayParams {
    origin    : vec3<f32>,
    threshold : f32,
    direction : vec3<f32>,
    prim_count: u32,
    inv_dir   : vec3<f32>,
    _pad      : u32,
};

@group(0) @binding(0) var<uniform>             ray_params  : RayParams;
@group(0) @binding(1) var<storage, read>       positions   : array<f32>;
@group(0) @binding(2) var<storage, read>       edge_pairs  : array<u32>;
@group(0) @binding(3) var<storage, read>       _unused     : array<u32>;
@group(0) @binding(4) var<storage, read_write> result      : array<atomic<u32>>;

var<workgroup> wg_best_dist : array<atomic<u32>, 64>;
var<workgroup> wg_best_id   : array<u32, 64>;

fn load_vert(vi: u32) -> vec3<f32> {
    let b = vi * 3u;
    return vec3<f32>(positions[b], positions[b + 1u], positions[b + 2u]);
}

/// Returns bitcast<u32>(dist_sq) on hit (dist_sq <= threshold^2), 0xFFFFFFFFu on miss.
fn ray_segment_dist_sq(edge: u32) -> u32 {
    let origin    = ray_params.origin;
    let dir       = ray_params.direction;
    let threshold = ray_params.threshold;

    let v0 = load_vert(edge_pairs[edge * 2u]);
    let v1 = load_vert(edge_pairs[edge * 2u + 1u]);

    let ab    = v1 - v0;
    let ab_sq = dot(ab, ab);

    var ray_t : f32;
    var seg_s : f32;

    if ab_sq < 1e-10 {
        ray_t = max(0.0, dot(v0 - origin, dir));
        seg_s = 0.0;
    } else {
        let ao   = origin - v0;
        let d1   = dot(dir, ab);
        let d4   = dot(dir, ao);
        let d3   = dot(ab, ao);
        let dnom = ab_sq - d1 * d1;
        if abs(dnom) < 1e-10 {
            seg_s = 0.0;
            ray_t = max(0.0, d4);
        } else {
            seg_s = clamp((d1 * d4 - ab_sq * d3) / dnom, 0.0, 1.0);
            ray_t = max(0.0, seg_s * d1 + d4);
        }
    }

    let cp      = v0 + ab * seg_s;
    let cr      = origin + dir * ray_t;
    let dist_sq = dot(cr - cp, cr - cp);

    if dist_sq > threshold * threshold { return 0xFFFFFFFFu; }
    return bitcast<u32>(dist_sq);
}

@compute @workgroup_size(64)
fn main(@builtin(local_invocation_id) lid: vec3<u32>) {
    let lane       = lid.x;
    let edge_count = ray_params.prim_count;

    atomicStore(&wg_best_dist[lane], 0xFFFFFFFFu);
    wg_best_id[lane] = 0xFFFFFFFFu;
    workgroupBarrier();

    var edge = lane;
    loop {
        if edge >= edge_count { break; }
        let d = ray_segment_dist_sq(edge);
        if d < atomicLoad(&wg_best_dist[lane]) {
            atomicStore(&wg_best_dist[lane], d);
            wg_best_id[lane] = edge;
        }
        edge = edge + 64u;
    }
    workgroupBarrier();

    if lane == 0u {
        var best_d  : u32 = 0xFFFFFFFFu;
        var best_id : u32 = 0xFFFFFFFFu;
        for (var i = 0u; i < 64u; i = i + 1u) {
            let d = atomicLoad(&wg_best_dist[i]);
            if d < best_d {
                best_d  = d;
                best_id = wg_best_id[i];
            }
        }
        if best_d != 0xFFFFFFFFu {
            atomicMin(&result[0], best_id);
            atomicMin(&result[1], best_d);
        }
    }
}
"#;

// VERTEX PICK — ray-point distance over all vertices
pub const VERTEX_PICK_WGSL: &str = r#"
struct RayParams {
    origin    : vec3<f32>,
    threshold : f32,
    direction : vec3<f32>,
    prim_count: u32,
    inv_dir   : vec3<f32>,
    _pad      : u32,
};

@group(0) @binding(0) var<uniform>             ray_params   : RayParams;
@group(0) @binding(1) var<storage, read>       positions    : array<f32>;
@group(0) @binding(2) var<storage, read>       _unused_a    : array<u32>;
@group(0) @binding(3) var<storage, read>       _unused_b    : array<u32>;
@group(0) @binding(4) var<storage, read_write> result       : array<atomic<u32>>;

var<workgroup> wg_best_dist : array<atomic<u32>, 64>;
var<workgroup> wg_best_id   : array<u32, 64>;

fn load_vert(vi: u32) -> vec3<f32> {
    let b = vi * 3u;
    return vec3<f32>(positions[b], positions[b + 1u], positions[b + 2u]);
}

fn ray_point_dist_sq(vi: u32) -> u32 {
    let origin    = ray_params.origin;
    let dir       = ray_params.direction;
    let threshold = ray_params.threshold;

    let p       = load_vert(vi);
    let t       = max(0.0, dot(p - origin, dir));
    let proj    = origin + dir * t;
    let dist_sq = dot(proj - p, proj - p);

    if dist_sq > threshold * threshold { return 0xFFFFFFFFu; }
    return bitcast<u32>(dist_sq);
}

@compute @workgroup_size(64)
fn main(@builtin(local_invocation_id) lid: vec3<u32>) {
    let lane         = lid.x;
    let vertex_count = ray_params.prim_count;

    atomicStore(&wg_best_dist[lane], 0xFFFFFFFFu);
    wg_best_id[lane] = 0xFFFFFFFFu;
    workgroupBarrier();

    var vi = lane;
    loop {
        if vi >= vertex_count { break; }
        let d = ray_point_dist_sq(vi);
        if d < atomicLoad(&wg_best_dist[lane]) {
            atomicStore(&wg_best_dist[lane], d);
            wg_best_id[lane] = vi;
        }
        vi = vi + 64u;
    }
    workgroupBarrier();

    if lane == 0u {
        var best_d  : u32 = 0xFFFFFFFFu;
        var best_id : u32 = 0xFFFFFFFFu;
        for (var i = 0u; i < 64u; i = i + 1u) {
            let d = atomicLoad(&wg_best_dist[i]);
            if d < best_d {
                best_d  = d;
                best_id = wg_best_id[i];
            }
        }
        if best_d != 0xFFFFFFFFu {
            atomicMin(&result[0], best_id);
            atomicMin(&result[1], best_d);
        }
    }
}
"#;
