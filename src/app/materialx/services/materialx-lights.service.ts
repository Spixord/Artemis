import { Injectable } from '@angular/core';
import * as THREE from 'three';
import { RGBELoader } from 'three-stdlib';

@Injectable({
  providedIn: 'root',
})
export class MaterialXLightsService {
  private lights: any = null;
  private lightrig: any = null;
  private lightData: any = null;
  private radianceTexture: any = null;
  private irradianceTexture: any = null;

  public get getLights(): any | null {
    return this.lights;
  }

  public get getLightRig(): any | null {
    return this.lightrig;
  }

  public get getLightData(): any | null {
    return this.lightData;
  }

  public get getRadianceTexture(): any | null {
    return this.radianceTexture;
  }

  public get getIrradianceTexture(): any | null {
    return this.irradianceTexture;
  }

  public async initializeLighting(
    mx: any,
    document: any,
    genContext: any,
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
  ): Promise<void> {
    const loader = new RGBELoader();
    let loadedTexture: any = await new Promise((resolve, reject) => {
      loader.load(
        'assets/hdri/san_giuseppe_bridge.hdr',
        resolve,
        undefined,
        reject,
      );
    });

    const lightParams = this.analyzeLightFromHDR(loadedTexture);
    this.lightrig = this.createLightMtlx(mx, lightParams, scene);
    document.importLibrary(this.lightrig);

    this.lights = this.findLights(document);
    this.lightData = this.registerLights(mx, this.lights, genContext);

    const split = this.splitHDR(loadedTexture, renderer);

    let radianceTexture = split.radiance;

    this.radianceTexture = this.prepareEnvTexture(
      radianceTexture,
      renderer.capabilities,
    );
    this.irradianceTexture = split.irradiance;

    radianceTexture.mapping = THREE.EquirectangularReflectionMapping;
    return radianceTexture;
  }

  private splitHDR(
    texture: any,
    renderer: THREE.WebGLRenderer,
  ): { radiance: any; irradiance: any } {
    const useHalfFloat = texture.type === THREE.HalfFloatType;
    const ArrayType = useHalfFloat ? Uint16Array : Float32Array;
    const textureType = useHalfFloat ? THREE.HalfFloatType : THREE.FloatType;

    const radianceData = new ArrayType(texture.image.data);
    const radianceTexture = new THREE.DataTexture(
      radianceData,
      texture.image.width,
      texture.image.height,
      texture.format,
      textureType,
    );

    radianceTexture.wrapS = THREE.RepeatWrapping;
    radianceTexture.minFilter = THREE.LinearMipmapLinearFilter;
    radianceTexture.magFilter = THREE.LinearFilter;
    radianceTexture.flipY = true;
    radianceTexture.generateMipmaps = true;
    radianceTexture.needsUpdate = true;

    const irradianceTexture = this.generateIrradianceMap(
      radianceTexture,
      renderer,
    );

    return { radiance: radianceTexture, irradiance: irradianceTexture };
  }

  /**
   * Generate diffuse irradiance map from radiance using Lambert convolution
   */
  private generateIrradianceMap(
    radianceTexture: any,
    renderer: THREE.WebGLRenderer,
  ): THREE.DataTexture {
    const size = 32;

    const convolutionMaterial = new THREE.ShaderMaterial({
      uniforms: {
        envMap: { value: radianceTexture },
      },
      vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
      fragmentShader: `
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
    float sampleDelta = 0.025;
    float nrSamples = 0.0;

    for(float phi = 0.0; phi < 2.0 * PI; phi += sampleDelta) {
      for(float theta = 0.0; theta < 0.5 * PI; theta += sampleDelta) {
        // Tangent space sample vector
        vec3 tangentSample = vec3(sin(theta) * cos(phi), sin(theta) * sin(phi), cos(theta));

        // Transform to world space around normal N
        vec3 up = abs(N.z) < 0.999 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
        vec3 tangent = normalize(cross(up, N));
        vec3 bitangent = cross(N, tangent);
        vec3 sampleVec = tangent * tangentSample.x + bitangent * tangentSample.y + N * tangentSample.z;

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
`,
    });

    const target = new THREE.WebGLRenderTarget(size, size / 2, {
      type: THREE.FloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    });

    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const quad = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      convolutionMaterial,
    );
    scene.add(quad);

    const currentRenderTarget = renderer.getRenderTarget();
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);

    const buffer = new Float32Array(size * (size / 2) * 4);
    renderer.readRenderTargetPixels(target, 0, 0, size, size / 2, buffer);

    renderer.setRenderTarget(currentRenderTarget);

    const irradianceTexture = new THREE.DataTexture(
      buffer,
      size,
      size / 2,
      THREE.RGBAFormat,
      THREE.FloatType,
    );
    irradianceTexture.wrapS = THREE.RepeatWrapping;
    irradianceTexture.minFilter = THREE.LinearMipmapLinearFilter;
    irradianceTexture.magFilter = THREE.LinearFilter;
    irradianceTexture.generateMipmaps = true;
    irradianceTexture.flipY = true;
    irradianceTexture.anisotropy = renderer.capabilities.getMaxAnisotropy();
    irradianceTexture.needsUpdate = true;

    target.dispose();
    quad.geometry.dispose();
    convolutionMaterial.dispose();

    return irradianceTexture;
  }

  /**
   * Analyze HDR to extract dominant light direction, color, and intensity
   */
  private analyzeLightFromHDR(texture: any): {
    direction: THREE.Vector3;
    color: THREE.Color;
    intensity: number;
  } {
    const data = texture.image.data;
    const width = texture.image.width;
    const height = texture.image.height;

    const convertHalfToFloat = (h: number) => {
      const s = (h & 0x8000) >> 15;
      const e = (h & 0x7c00) >> 10;
      const f = h & 0x03ff;

      if (e === 0) {
        return (s ? -1 : 1) * Math.pow(2, -14) * (f / Math.pow(2, 10));
      } else if (e === 0x1f) {
        return f ? NaN : (s ? -1 : 1) * Infinity;
      }

      return (s ? -1 : 1) * Math.pow(2, e - 15) * (1 + f / Math.pow(2, 10));
    };

    const getPixelValue = (
      x: number,
      y: number,
    ): { r: number; g: number; b: number } => {
      const i = (y * width + x) * 4;
      let r = data[i];
      let g = data[i + 1];
      let b = data[i + 2];

      if (texture.type === THREE.HalfFloatType) {
        r = convertHalfToFloat(r);
        g = convertHalfToFloat(g);
        b = convertHalfToFloat(b);
      }

      return { r, g, b };
    };

    let maxBrightness = 0;
    let maxX = 0;
    let maxY = 0;

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const pixel = getPixelValue(x, y);
        const brightness = Math.max(pixel.r, pixel.g, pixel.b);

        if (brightness > maxBrightness) {
          maxBrightness = brightness;
          maxX = x;
          maxY = y;
        }
      }
    }

    const u = maxX / width;
    let v = maxY / height;
    v = 1.0 - v;

    const phi = v * Math.PI;
    const theta = u * 2.0 * Math.PI;
    const sinPhi = Math.sin(phi);

    const direction = new THREE.Vector3(
      -(sinPhi * Math.sin(theta)),
      Math.cos(phi),
      sinPhi * Math.cos(theta),
    );

    const sampleRadius = Math.max(
      3,
      Math.floor(Math.min(width, height) * 0.025),
    );
    let totalR = 0,
      totalG = 0,
      totalB = 0;
    let totalWeight = 0;

    for (let dy = -sampleRadius; dy <= sampleRadius; dy++) {
      for (let dx = -sampleRadius; dx <= sampleRadius; dx++) {
        const sx = maxX + dx;
        const sy = maxY + dy;

        if (sx >= 0 && sx < width && sy >= 0 && sy < height) {
          const distance = Math.sqrt(dx * dx + dy * dy);
          const weight = Math.exp(
            -(distance * distance) /
              (2 * (sampleRadius / 2) * (sampleRadius / 2)),
          );

          const pixel = getPixelValue(sx, sy);

          totalR += pixel.r * weight;
          totalG += pixel.g * weight;
          totalB += pixel.b * weight;
          totalWeight += weight;
        }
      }
    }

    let avgR = totalR / totalWeight;
    let avgG = totalG / totalWeight;
    let avgB = totalB / totalWeight;

    const avgBrightness = (avgR + avgG + avgB) / 3;

    const luminance = 0.2126 * avgR + 0.7152 * avgG + 0.0722 * avgB;

    const intensity = luminance / 100.0;

    const color = new THREE.Color(
      avgR / avgBrightness,
      avgG / avgBrightness,
      avgB / avgBrightness,
    );

    const maxColorComponent = Math.max(color.r, color.g, color.b);
    if (maxColorComponent > 1.0) {
      color.r /= maxColorComponent;
      color.g /= maxColorComponent;
      color.b /= maxColorComponent;
    }

    return { direction, color, intensity };
  }

  private initializeDefaultLight(
    lightParams: {
      direction: THREE.Vector3;
      color: THREE.Color;
      intensity: number;
    },
    scene: THREE.Scene,
  ): void {
    const color = new THREE.Color(
      lightParams.color.r,
      lightParams.color.g,
      lightParams.color.b,
    );
    const intensity = lightParams.intensity;

    const directionalLight = new THREE.DirectionalLight(color, intensity);

    directionalLight.position.set(
      lightParams.direction.x * 5,
      -(lightParams.direction.y * 5),
      -(lightParams.direction.z * 5),
    );

    directionalLight.target.position.set(0, 0, 0);
    directionalLight.castShadow = true;
    directionalLight.shadow.bias = -0.005;
    directionalLight.shadow.normalBias = 0.02;
    directionalLight.name = 'Default Directional Light';
    directionalLight.shadow.camera.updateProjectionMatrix();

    scene.add(directionalLight);
    scene.add(directionalLight.target);

    const directionalLightHelper = new THREE.DirectionalLightHelper(
      directionalLight,
      1,
      0xff8800,
    );
    directionalLightHelper.name = 'Default Directional Light Helper';
    scene.add(directionalLightHelper);
  }

  createLightMtlx(
    mx: any,
    lightParams: {
      direction: THREE.Vector3;
      color: THREE.Color;
      intensity: number;
    },
    scene: THREE.Scene,
  ) {
    this.initializeDefaultLight(lightParams, scene);
    const doc = mx.createDocument();
    const dirLight = doc.addNode(
      'directional_light',
      'dir_light',
      'lightshader',
    );

    const directionInput = dirLight.addInput('direction');
    directionInput.setValueVector3(
      new mx.Vector3(
        lightParams.direction.x,
        lightParams.direction.y,
        lightParams.direction.z,
      ),
    );

    const colorInput = dirLight.addInput('color');
    colorInput.setValueColor3(
      new mx.Color3(
        lightParams.color.r,
        lightParams.color.g,
        lightParams.color.b,
      ),
    );

    const intensityInput = dirLight.addInput('intensity');
    intensityInput.setValueFloat(lightParams.intensity);

    return doc;
  }

  /**
   * Initialized the environment texture as MaterialX expects it
   * @param {THREE.Texture} texture
   * @param {Object} capabilities
   * @returns {THREE.Texture}
   */
  prepareEnvTexture(texture: any, capabilities: any) {
    let newTexture = new THREE.DataTexture(
      texture.image.data,
      texture.image.width,
      texture.image.height,
      texture.format,
      texture.type,
    );
    newTexture.wrapS = THREE.RepeatWrapping;
    newTexture.anisotropy = capabilities.getMaxAnisotropy();
    newTexture.minFilter = THREE.LinearMipmapLinearFilter;
    newTexture.magFilter = THREE.LinearFilter;
    newTexture.generateMipmaps = true;
    newTexture.needsUpdate = true;

    return newTexture;
  }

  /**
   * Return the global light rotation matrix
   */
  getLightRotation() {
    return new THREE.Matrix4().makeRotationY(Math.PI / 2);
  }

  public updateLightFromThreeJS(threeLight: THREE.DirectionalLight): void {
    if (!this.lightData || this.lightData.length === 0) return;

    // Get the direction from Three.js light position (normalized)
    const direction = new THREE.Vector3()
      .copy(threeLight.position)
      .normalize()
      .negate(); // MaterialX expects direction TO the light, Three.js stores position

    // Update the first light data (assuming it's the main directional light)
    this.lightData[0].direction = direction;
    this.lightData[0].color = new THREE.Vector3(
      threeLight.color.r,
      threeLight.color.g,
      threeLight.color.b,
    );
    this.lightData[0].intensity = threeLight.intensity;
  }

  /**
   * Returns all lights nodes in a MaterialX document
   * @param {mx.Document} doc
   * @returns {Array.<mx.Node>}
   */
  findLights(doc: any) {
    let lights = [];
    for (let node of doc.getNodes()) {
      if (node.getType() === 'lightshader') lights.push(node);
    }
    return lights;
  }

  /**
   * Register lights in shader generation context
   * @param {Object} mx MaterialX Module
   * @param {Array.<mx.Node>} lights Light nodes
   * @param {mx.GenContext} genContext Shader generation context
   * @returns {Array.<mx.Node>}
   */
  registerLights(mx: any, lights: any, genContext: any) {
    mx.HwShaderGenerator.unbindLightShaders(genContext);

    const lightTypesBound: any = {};
    const lightData = [];
    let lightId = 1;
    for (let light of lights) {
      let nodeDef = light.getNodeDef();
      let nodeName = nodeDef.getName();
      if (!lightTypesBound[nodeName]) {
        lightTypesBound[nodeName] = lightId;
        mx.HwShaderGenerator.bindLightShader(nodeDef, lightId++, genContext);
      }

      const lightDirection = light
        .getValueElement('direction')
        .getValue()
        .getData()
        .data();
      const lightColor = light
        .getValueElement('color')
        .getValue()
        .getData()
        .data();
      const lightIntensity = light
        .getValueElement('intensity')
        .getValue()
        .getData();

      let rotatedLightDirection = new THREE.Vector3(...lightDirection);
      rotatedLightDirection.transformDirection(this.getLightRotation());

      lightData.push({
        type: lightTypesBound[nodeName],
        direction: rotatedLightDirection,
        color: new THREE.Vector3(...lightColor),
        intensity: lightIntensity,
      });
    }

    // Make sure max light count is large enough
    genContext.getOptions().hwMaxActiveLightSources = Math.max(
      genContext.getOptions().hwMaxActiveLightSources,
      lights.length,
    );

    return lightData;
  }
}
