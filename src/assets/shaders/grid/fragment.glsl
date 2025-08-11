varying vec3 worldPosition;
varying vec3 localPosition;

uniform float gridScale;
uniform float gridMinPixelsBetweenCells;
uniform vec3 gridColorThin;
uniform vec3 gridColorThick;
uniform vec3 xAxisColor;
uniform vec3 zAxisColor;
uniform float nearDistance;
uniform float farDistance;
uniform float axisWidth;

float getGrid(float space, float gridWidth) {
    vec2 p = worldPosition.xz / space;
    vec2 size = fwidth(p) * gridWidth;
    vec2 a = abs(fract(p - 0.5) - 0.5) / size;
    return min(a.x, a.y);
}

float getAxisLine(float coord, float width) {
    float line = abs(coord);
    float lineWidth = fwidth(coord) * width;
    return 1.0 - smoothstep(0.0, lineWidth, line);
}

void main() {
    float cameraDistance = distance(cameraPosition, worldPosition);

    float fadeFactor = 1.0 - smoothstep(nearDistance * 0.5, farDistance, cameraDistance);

    if (fadeFactor <= 0.0) {
        discard;
    }

    // Grid calculations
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

    // Axis calculations - X axis runs along Z=0, Z axis runs along X=0
    float xAxis = getAxisLine(worldPosition.z, axisWidth);
    float zAxis = getAxisLine(worldPosition.x, axisWidth);

    // Combine grid and axes
    vec3 finalColor = vec3(0.0);
    float finalAlpha = 0.0;

    // Apply grid
    if (gridStrength > 0.01) {
        vec3 gridColor = mix(gridColorThin, gridColorThick, smoothstep(0.0, 0.8, gridStrength));
        finalColor = gridColor;
        finalAlpha = gridStrength * 0.8;
    }

    // Apply X-axis (red) - line at Z=0
    if (xAxis > 0.01) {
        finalColor = mix(finalColor, xAxisColor, xAxis * 0.9);
        finalAlpha = max(finalAlpha, xAxis * 0.9);
    }

    // Apply Z-axis (blue) - line at X=0
    if (zAxis > 0.01) {
        finalColor = mix(finalColor, zAxisColor, zAxis * 0.9);
        finalAlpha = max(finalAlpha, zAxis * 0.9);
    }

    // Apply fade factor
    finalAlpha *= fadeFactor;

    if (finalAlpha <= 0.01) {
        discard;
    }

    gl_FragColor = vec4(finalColor, finalAlpha);
}
