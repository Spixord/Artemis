uniform vec2 resolution;
uniform float thickness;

attribute vec3 direction;
attribute float side;

void main() {
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vec4 mvDir = modelViewMatrix * vec4(direction, 0.0);

    // Project to clip space
    vec4 clipPos = projectionMatrix * mvPos;
    vec4 clipDir = projectionMatrix * (mvPos + mvDir) - clipPos;

    // Convert to screen space
    vec2 screenPos = clipPos.xy / clipPos.w;
    vec2 screenDir = normalize(clipDir.xy / clipPos.w);

    // Perpendicular direction for thickness
    vec2 perpDir = vec2(-screenDir.y, screenDir.x);

    // Expand quad in screen space
    vec2 offset = perpDir * side * thickness / resolution;
    screenPos += offset;

    // Convert back to clip space
    gl_Position = vec4(screenPos * clipPos.w, clipPos.z, clipPos.w);
}