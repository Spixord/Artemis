uniform sampler2D tMask;
uniform vec2 resolution;
uniform vec3 outlineColor;
uniform float outlineThickness;

varying vec2 vUv;

void main() {
    vec2 texel = 1.0 / resolution;

    float mask = texture2D(tMask, vUv).r;

    // Edge detection
    float maskN = texture2D(tMask, vUv + vec2(0.0, texel.y * outlineThickness)).r;
    float maskS = texture2D(tMask, vUv + vec2(0.0, -texel.y * outlineThickness)).r;
    float maskE = texture2D(tMask, vUv + vec2(texel.x * outlineThickness, 0.0)).r;
    float maskW = texture2D(tMask, vUv + vec2(-texel.x * outlineThickness, 0.0)).r;

    float maxMask = max(max(maskN, maskS), max(maskE, maskW));

    // Only show outline where we have neighboring mask but no mask at current pixel
    float outline = (1.0 - mask) * maxMask;

    // Smooth/falloff control (anti-aliasing)
    float alpha = smoothstep(0.01, 0.9, outline);

    // Output only outline color with alpha — composited by GPU
    gl_FragColor = vec4(outlineColor, alpha);
}
