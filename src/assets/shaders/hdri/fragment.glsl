uniform sampler2D envMap;
varying vec2 vUv;

#define PI 3.14159265359

vec3 uvToXYZ(vec2 uv) {
    float phi = uv.y * PI;
    float theta = uv.x * 2.0 * PI;
    float sinPhi = sin(phi);
    return vec3(sinPhi * cos(theta), cos(phi), sinPhi * sin(theta));
}

vec2 xyzToUV(vec3 dir) {
    float phi = acos(clamp(dir.y, -1.0, 1.0));
    float theta = atan(dir.z, dir.x);
    if(theta < 0.0) theta += 2.0 * PI;
    return vec2(theta / (2.0 * PI), phi / PI);
}

void main() {
    vec3 N = normalize(uvToXYZ(vUv));
    vec3 irradiance = vec3(0.0);

    // Convolve using Riemann sum
    float sampleDelta = 0.001;
    float nrSamples = 0.0;

    for(float phi = 0.0; phi < 2.0 * PI; phi += sampleDelta) {
        for(float theta = 0.0; theta < 0.5 * PI; theta += sampleDelta) {
            // Tangent space sample vector
            vec3 tangentSample = vec3(
                sin(theta) * cos(phi),
                sin(theta) * sin(phi),
                cos(theta)
            );

            // Transform to world space around normal N
            vec3 up = abs(N.z) < 0.999 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
            vec3 tangent = normalize(cross(up, N));
            vec3 bitangent = cross(N, tangent);
            vec3 sampleVec = tangent * tangentSample.x
                           + bitangent * tangentSample.y
                           + N * tangentSample.z;

            // Sample from environment
            vec2 sampleUV = xyzToUV(normalize(sampleVec));
            irradiance += texture2D(envMap, sampleUV).rgb * cos(theta) * sin(theta);
            nrSamples++;
        }
    }

    irradiance = PI * irradiance / nrSamples;

    // Apply subtle tone mapping to prevent overexposure
    vec3 mapped = irradiance / (irradiance + vec3(1.0));

    gl_FragColor = vec4(mapped, 1.0);
}
