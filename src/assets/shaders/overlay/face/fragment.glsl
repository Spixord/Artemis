uniform sampler2D overlayTexture;
uniform float faceCount;
uniform vec3 selectedFillColor;

varying float vFaceId;
varying vec3 vBary;

void main() {
    int fi = int(floor(vFaceId + 0.5));
    if (fi < 0 || fi >= int(faceCount)) discard;

    vec4 col = texelFetch(overlayTexture, ivec2(fi, 0), 0);
    bool isSelected = col.a > (1.0/255.0);

    if (isSelected) {
        // Selected face: purple fill with transparency
        gl_FragColor = vec4(selectedFillColor, 0.2);
    } else {
        // Unselected face: invisible but still pickable
        // Use very low alpha so it doesn't show but raycasting works
        gl_FragColor = vec4(0.0, 0.0, 0.0, 0.001);
    }
}