uniform sampler2D tDiffuse;
uniform sampler2D tMask;
uniform vec2 resolution;
uniform vec3 outlineColor;
uniform float outlineThickness;

varying vec2 vUv;

void main() {
  vec2 texel = 1.0 / resolution;

  // Sample the mask at current position
  float mask = texture2D(tMask, vUv).r;

  // Sample surrounding pixels for edge detection
  float maskN = texture2D(tMask, vUv + vec2(0.0, texel.y) * outlineThickness).r;
  float maskS = texture2D(tMask, vUv + vec2(0.0, -texel.y) * outlineThickness).r;
  float maskE = texture2D(tMask, vUv + vec2(texel.x, 0.0) * outlineThickness).r;
  float maskW = texture2D(tMask, vUv + vec2(-texel.x, 0.0) * outlineThickness).r;

  // Also check diagonal neighbors for better outline quality
  float maskNE = texture2D(tMask, vUv + vec2(texel.x, texel.y) * outlineThickness).r;
  float maskNW = texture2D(tMask, vUv + vec2(-texel.x, texel.y) * outlineThickness).r;
  float maskSE = texture2D(tMask, vUv + vec2(texel.x, -texel.y) * outlineThickness).r;
  float maskSW = texture2D(tMask, vUv + vec2(-texel.x, -texel.y) * outlineThickness).r;

  // Calculate if we're on an edge (object boundary)
  float maxMask = max(max(max(maskN, maskS), max(maskE, maskW)), max(max(maskNE, maskNW), max(maskSE, maskSW)));

  // Create outline: show outline color where we have no mask but neighbors do
  float outline = (1.0 - mask) * maxMask;

  // Get original color
  vec4 originalColor = texture2D(tDiffuse, vUv);

  // Only apply outline effect where outline > 0, otherwise keep original color unchanged
  vec3 finalColor = outline > 0.0 ? outlineColor : originalColor.rgb;

  gl_FragColor = vec4(finalColor, originalColor.a);
}
