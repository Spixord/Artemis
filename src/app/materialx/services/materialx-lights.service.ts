import { inject, Injectable } from '@angular/core';
import * as THREE from 'three';
import { RGBELoader } from 'three-stdlib';
import { ShaderLoaderService } from '@services/shader-loader.service';

/**
 * Service for managing MaterialX lighting integration with Three.js
 * Handles HDR environment map loading, light extraction, and MaterialX light setup
 */
@Injectable({
  providedIn: 'root',
})
export class MaterialXLightsService {
  private lights: any = null;
  private lightrig: any = null;
  private lightData: any = null;
  private radianceTexture: any = null;
  private irradianceTexture: any = null;

  private readonly shaderLoaderService = inject(ShaderLoaderService);

  /**
   * Get the array of MaterialX light nodes
   * @returns Array of MaterialX light nodes or null if not initialized
   */
  public get getLights(): any | null {
    return this.lights;
  }

  /**
   * Get the MaterialX light rig document
   * @returns MaterialX document containing light definitions or null if not initialized
   */
  public get getLightRig(): any | null {
    return this.lightrig;
  }

  /**
   * Get the processed light data array
   * @returns Array of light data objects containing type, direction, color, and intensity
   */
  public get getLightData(): any | null {
    return this.lightData;
  }

  /**
   * Get the radiance texture for environment reflections
   * @returns Radiance texture or null if not initialized
   */
  public get getRadianceTexture(): any | null {
    return this.radianceTexture;
  }

  /**
   * Get the irradiance texture for diffuse lighting
   * @returns Irradiance texture or null if not initialized
   */
  public get getIrradianceTexture(): any | null {
    return this.irradianceTexture;
  }

  /**
   * Initialize the complete lighting system from HDR environment map
   * Loads HDR, extracts light parameters, creates MaterialX lights, and generates IBL textures
   * @param mx - MaterialX library instance
   * @param document - MaterialX document to import lights into
   * @param genContext - Shader generation context for light registration
   * @param renderer - Three.js WebGL renderer for texture processing
   * @param scene - Three.js scene to add lights to
   * @returns Promise resolving to the prepared radiance texture
   */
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

    const split = await this.splitHDR(loadedTexture, renderer);

    let radianceTexture = split.radiance;

    this.radianceTexture = this.prepareEnvTexture(
      radianceTexture,
      renderer.capabilities,
    );
    this.irradianceTexture = split.irradiance;

    radianceTexture.mapping = THREE.EquirectangularReflectionMapping;
    return radianceTexture;
  }

  /**
   * Split HDR texture into separate radiance and irradiance maps
   * Creates a high-quality radiance map with mipmaps and generates a diffuse irradiance map
   * @param texture - The source HDR texture to split
   * @param renderer - Three.js WebGL renderer for processing
   * @returns Promise resolving to object containing radiance and irradiance textures
   */
  private async splitHDR(
    texture: any,
    renderer: THREE.WebGLRenderer,
  ): Promise<{ radiance: any; irradiance: any }> {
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

    const irradianceTexture = await this.generateIrradianceMap(
      radianceTexture,
      renderer,
    );

    return { radiance: radianceTexture, irradiance: irradianceTexture };
  }

  /**
   * Generate diffuse irradiance map from radiance using Lambert convolution
   * Uses custom shader to perform spherical harmonic convolution for diffuse IBL
   * @param radianceTexture - Source radiance environment map
   * @param renderer - Three.js WebGL renderer for render-to-texture operations
   * @returns Promise resolving to the generated irradiance texture
   */
  private async generateIrradianceMap(
    radianceTexture: any,
    renderer: THREE.WebGLRenderer,
  ): Promise<THREE.DataTexture> {
    const size = 32;

    const [vertexShader, fragmentShader] = await Promise.all([
      this.shaderLoaderService.loadShader('hdri/vertex.glsl'),
      this.shaderLoaderService.loadShader('hdri/fragment.glsl'),
    ]);

    const convolutionMaterial = new THREE.ShaderMaterial({
      uniforms: {
        envMap: { value: radianceTexture },
      },
      vertexShader,
      fragmentShader,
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
   * Scans the HDR image to find the brightest point and samples surrounding area
   * Uses Gaussian weighting to determine average light properties
   * @param texture - HDR texture to analyze
   * @returns Object containing light direction vector, color, and intensity
   */
  private analyzeLightFromHDR(texture: any): {
    direction: THREE.Vector3;
    color: THREE.Color;
    intensity: number;
  } {
    const data = texture.image.data;
    const width = texture.image.width;
    const height = texture.image.height;

    /**
     * Convert IEEE 754 half-float to JavaScript number
     * @param h - 16-bit half-float value
     * @returns Converted floating point number
     */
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

    /**
     * Get RGB values at specific pixel coordinates
     * @param x - X coordinate
     * @param y - Y coordinate
     * @returns RGB color values
     */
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

    // Find brightest pixel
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

  /**
   * Initialize a default Three.js directional light based on HDR analysis
   * Creates and adds a directional light with helper to the scene
   * @param lightParams - Light parameters extracted from HDR (direction, color, intensity)
   * @param scene - Three.js scene to add the light to
   */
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

  /**
   * Create a MaterialX light document from analyzed light parameters
   * Initializes both Three.js and MaterialX directional lights
   * @param mx - MaterialX library instance
   * @param lightParams - Light parameters (direction, color, intensity)
   * @param scene - Three.js scene for the default light
   * @returns MaterialX document containing the light definition
   */
  private createLightMtlx(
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
   * Prepare environment texture with MaterialX-compatible settings
   * Configures texture wrapping, filtering, and mipmaps for environment mapping
   * @param texture - Source texture to prepare
   * @param capabilities - WebGL renderer capabilities for optimal settings
   * @returns Configured DataTexture ready for MaterialX use
   */
  private prepareEnvTexture(texture: any, capabilities: any) {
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
   * Applies a 90-degree Y-axis rotation for light coordinate system alignment
   * @returns 4x4 rotation matrix for light transformations
   */
  public getLightRotation() {
    return new THREE.Matrix4().makeRotationY(Math.PI / 2);
  }

  /**
   * Update MaterialX light data from a Three.js directional light
   * Synchronizes MaterialX light parameters with Three.js light state
   * @param threeLight - Three.js DirectionalLight to sync from
   */
  public updateLightFromThreeJS(threeLight: THREE.DirectionalLight): void {
    if (!this.lightData || this.lightData.length === 0) return;

    const direction = new THREE.Vector3()
      .copy(threeLight.position)
      .normalize()
      .negate();

    this.lightData[0].direction = direction;
    this.lightData[0].color = new THREE.Vector3(
      threeLight.color.r,
      threeLight.color.g,
      threeLight.color.b,
    );
    this.lightData[0].intensity = threeLight.intensity;
  }

  /**
   * Find all light shader nodes in a MaterialX document
   * @param doc - MaterialX document to search
   * @returns Array of light shader nodes found in the document
   */
  private findLights(doc: any) {
    let lights = [];
    for (let node of doc.getNodes()) {
      if (node.getType() === 'lightshader') lights.push(node);
    }
    return lights;
  }

  /**
   * Register lights in shader generation context
   * Binds light shaders and extracts light data for rendering
   * Applies global light rotation and configures max active light sources
   * @param mx - MaterialX library instance
   * @param lights - Array of MaterialX light nodes to register
   * @param genContext - Shader generation context
   * @returns Array of processed light data with type, direction, color, and intensity
   */
  private registerLights(mx: any, lights: any, genContext: any) {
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

    genContext.getOptions().hwMaxActiveLightSources = Math.max(
      genContext.getOptions().hwMaxActiveLightSources,
      lights.length,
    );

    return lightData;
  }
}
