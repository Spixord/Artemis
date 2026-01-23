precision highp float;
varying vec2 vUv;
uniform float uRadius;// base radius
uniform float uFeather;// anti-alias softness
uniform float uScale;// scale factor
uniform float uThickness;// stroke width

float sdCircle(vec2 p, float r) {
    return length(p) - r;
}

void main() {
    vec2 p = vUv * uScale;
    float d = sdCircle(p, uRadius);

    // White stroke ring (no fill)
    float edgeInner = uRadius - uThickness * 0.5;
    float edgeOuter = uRadius + uThickness * 0.5;

    float inner = smoothstep(edgeInner - fwidth(d) * uFeather, edgeInner, length(p));
    float outer = 1.0 - smoothstep(edgeOuter, edgeOuter + fwidth(d) * uFeather, length(p));
    float alpha = inner * outer;

    if (alpha < 0.001) discard;

    gl_FragColor = vec4(vec3(1.0), alpha);// pure white stroke
}
