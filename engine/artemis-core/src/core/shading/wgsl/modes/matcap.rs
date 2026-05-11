pub const WGSL_MODE_MATCAP: &str = r#"
@group(1) @binding(0) var matcap_tex:     texture_2d<f32>;
@group(1) @binding(1) var matcap_sampler: sampler;

fn shade(surface: SurfaceData) -> vec4<f32> {
    // Reflect the view-space normal so the highlight tracks the camera correctly.
    let n  = normalize(surface.view_normal);
    let r  = reflect(vec3<f32>(0.0, 0.0, 1.0), n);

    let m  = 2.0 * sqrt(r.x * r.x + r.y * r.y + (r.z + 1.0) * (r.z + 1.0));
    let uv = vec2<f32>(r.x / m + 0.5, r.y / m + 0.5);

    var col = textureSample(matcap_tex, matcap_sampler, uv).rgb;

    // pow < 1.0 brightens midtones
    col = pow(col, vec3<f32>(0.6));

    return vec4<f32>(col, 1.0);
}
"#;
