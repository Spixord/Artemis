varying vec3 worldPosition;
varying vec3 localPosition;

uniform float gridScale;
uniform float gridMinPixelsBetweenCells;
uniform vec3 gridColorThin;
uniform vec3 gridColorThick;
uniform float nearDistance;
uniform float farDistance;

float getGrid(float space, float gridWidth) {
    vec2 p = worldPosition.xy / space;
    vec2 size = fwidth(p) * gridWidth;
    vec2 a = abs(fract(p - 0.5) - 0.5) / size;
    return min(a.x, a.y);
}

void main() {
    float cameraDistance = distance(cameraPosition, worldPosition);

    float fadeFactor = 1.0 - smoothstep(nearDistance * 0.5, farDistance, cameraDistance);

    if (fadeFactor <= 0.0) {
        discard;
    }

    float grid1 = getGrid(gridScale, 1.0);
    float grid2 = getGrid(gridScale * 10.0, 1.5);
    float grid3 = getGrid(gridScale * 100.0, 2.0);

    float gridStrength = 0.0;

    if (cameraDistance < nearDistance * 2.0) {
        gridStrength = max(gridStrength, (1.0 - grid1) * 0.3);
    }

    if (cameraDistance < nearDistance * 10.0) {
        gridStrength = max(gridStrength, (1.0 - grid2) * 0.6);
    }

    gridStrength = max(gridStrength, (1.0 - grid3) * 0.8);
    gridStrength *= fadeFactor;

    if (gridStrength <= 0.01) {
        discard;
    }

    vec3 color = mix(gridColorThin, gridColorThick, smoothstep(0.0, 0.8, gridStrength));
    gl_FragColor = vec4(color, gridStrength * 0.8);
}
