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

  // DEBUG: Uncomment this line to see if mask has any data at all
   //gl_FragColor = vec4(mask, mask, mask, 1.0); return;

  // Simplified edge detection - just check 4 cardinal directions
  float maskN = texture2D(tMask, vUv + vec2(0.0, texel.y * outlineThickness)).r;
  float maskS = texture2D(tMask, vUv + vec2(0.0, -texel.y * outlineThickness)).r;
  float maskE = texture2D(tMask, vUv + vec2(texel.x * outlineThickness, 0.0)).r;
  float maskW = texture2D(tMask, vUv + vec2(-texel.x * outlineThickness, 0.0)).r;

  // Find maximum mask value in neighborhood
  float maxMask = max(max(maskN, maskS), max(maskE, maskW));

  // Outline appears where current pixel has no mask but neighbors do
  float outline = (1.0 - mask) * maxMask;

  // Get original scene color
  vec4 originalColor = texture2D(tDiffuse, vUv);

  // Mix outline color with original
  vec3 finalColor = mix(originalColor.rgb, outlineColor, outline);

  gl_FragColor = vec4(finalColor, originalColor.a);
}
