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
