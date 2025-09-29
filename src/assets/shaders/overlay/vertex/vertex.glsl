uniform float pointSize;
uniform vec2 resolution;
uniform int selectedVertex;
uniform int hoveredVertex;
uniform float vertexOffset;

attribute float vertexIndex;
varying float vVertexIndex;
varying vec3 vWorldPosition;

void main() {
    // Calculate vertex normal (for geometry with normals)
    vec3 vertexNormal = normal;

    // If no normals available, use view direction as fallback
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vec3 viewDir = normalize(cameraPosition - worldPos.xyz);
    if (length(vertexNormal) < 0.1) {
        vertexNormal = viewDir;
    }

    // Offset vertex along normal/view direction to prevent z-fighting
    vec3 offsetPosition = position + vertexNormal * vertexOffset;

    vec4 mvPosition = modelViewMatrix * vec4(offsetPosition, 1.0);
    gl_Position = projectionMatrix * mvPosition;

    // Consistent screen-space point size with distance scaling
    float distance = length(mvPosition.xyz);
    float screenPointSize = pointSize * (resolution.y * 0.1) / distance;
    gl_PointSize = clamp(screenPointSize, 6.0, 24.0);

    // Pass data to fragment shader
    vVertexIndex = vertexIndex;
    vWorldPosition = worldPos.xyz;
}