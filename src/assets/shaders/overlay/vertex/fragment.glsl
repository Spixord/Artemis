uniform vec3 color;
uniform vec3 selectedColor;
uniform vec3 hoverColor;
uniform int selectedVertex;
uniform int hoveredVertex;

varying float vVertexIndex;
varying vec3 vWorldPosition;

void main() {
    // Perfect circular points with smooth edges
    vec2 center = gl_PointCoord - vec2(0.5);
    float dist = length(center);

    // Sharp circular cutoff
    if (dist > 0.5) discard;

    // Smooth antialiasing at edges
    float alpha = 1.0 - smoothstep(0.35, 0.5, dist);

    // Determine color based on state
    vec3 finalColor = color;
    if (int(vVertexIndex) == selectedVertex) {
        finalColor = selectedColor;
    } else if (int(vVertexIndex) == hoveredVertex) {
        finalColor = hoverColor;
    }

    gl_FragColor = vec4(finalColor, alpha);
}