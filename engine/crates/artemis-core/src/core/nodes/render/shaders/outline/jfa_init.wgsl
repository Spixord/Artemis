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
