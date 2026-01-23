attribute float faceId;
attribute vec3 barycentric;

varying float vFaceId;
varying vec3 vBary;

void main() {
    vFaceId = faceId;
    vBary = barycentric;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
}