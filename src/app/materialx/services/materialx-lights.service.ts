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
  ): Promise<void> {
    this.lightrig = this.createLightMtlx(mx);
    document.importLibrary(this.lightrig);

    // Register lights with generation context
    this.lights = this.findLights(document);
    this.lightData = this.registerLights(mx, this.lights, genContext);
    const loader = new RGBELoader();
    let radianceTexture: any = await new Promise((resolve, reject) => {
      loader.load(
        'assets/hdri/Lights/san_giuseppe_bridge_split.hdr',
        resolve,
        undefined,
        reject,
      );
    });

    const irradianceTexture: any = await new Promise((resolve, reject) => {
      loader.load(
        'assets/hdri/Lights/irradiance/san_giuseppe_bridge_split.hdr',
        resolve,
        undefined,
        reject,
      );
    });
    this.radianceTexture = this.prepareEnvTexture(
      radianceTexture,
      renderer.capabilities,
    );
    this.irradianceTexture = this.prepareEnvTexture(
      irradianceTexture,
      renderer.capabilities,
    );

    this.sceneCoreService.scene.userData['isRealBg'] = false;
    radianceTexture.mapping = THREE.EquirectangularReflectionMapping;
    return radianceTexture;
  }

  createLightMtlx(mx: any) {
    const doc = mx.createDocument();
    // Create the directional light node
    const dirLight = doc.addNode(
      'directional_light',
      'dir_light',
      'lightshader',
    );

    // Add direction input
    const directionInput = dirLight.addInput('direction');
    directionInput.setValueVector3(
      new mx.Vector3(0.514434, -0.479014, -0.711269),
    );

    // Add color input
    const colorInput = dirLight.addInput('color');
    colorInput.setValueColor3(new mx.Color3(1, 0.894474, 0.567234));

    // Add intensity input
    const intensityInput = dirLight.addInput('intensity');
    intensityInput.setValueFloat(2.52776);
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
