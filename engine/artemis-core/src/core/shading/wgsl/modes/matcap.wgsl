@group(2) @binding(0) var matcap_tex:     texture_2d<f32>;
@group(2) @binding(1) var matcap_sampler: sampler;

fn shade(surface: SurfaceData) -> vec4<f32> {
    let n = normalize(surface.view_normal);

    // Camera looks down -Z in view space
    let r = reflect(vec3<f32>(0.0, 0.0, -1.0), n);

    let m = max(2.0 * sqrt(
        r.x * r.x +
        r.y * r.y +
        (r.z + 1.0) * (r.z + 1.0)
    ), 1e-5);

    let uv = vec2<f32>(r.x / m + 0.5, r.y / m + 0.5);

    var col = textureSample(matcap_tex, matcap_sampler, uv).rgb;

    // pow < 1.0 brightens midtones
    col = pow(col, vec3<f32>(0.6));

    return vec4<f32>(col, 1.0);
}
