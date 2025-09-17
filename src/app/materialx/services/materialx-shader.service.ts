import { inject, Injectable } from '@angular/core';
import { MaterialXWasmService } from '@app/materialx/services/materialx-wasm.service';
import * as THREE from 'three';
import { MaterialXLightsService } from '@app/materialx/services/materialx-lights.service';
import { SceneCoreService } from '@services/scene-core.service';
import { MaterialXUniformService } from '@app/materialx/services/materialx-uniforms.service';
import { ObjectSelectionService } from '@services/object-selection.service';

@Injectable({
  providedIn: 'root',
})
export class MaterialXShaderService {
  private readonly materialXWasmService = inject(MaterialXWasmService);
  private readonly materialXLightsService = inject(MaterialXLightsService);
  private readonly materialXUniformService = inject(MaterialXUniformService);
  private readonly objectSelectionService = inject(ObjectSelectionService);
  private readonly sceneCoreService = inject(SceneCoreService);

  public initDefaultConfig(): void {
    const mx = this.materialXWasmService.module;
    if (!mx) {
      throw new Error('Wasm module not initialized');
    }
    const doc = this.materialXWasmService.getDocument;
    const surfaceNode = doc.addNode(
      'standard_surface',
      'surface',
      'surfaceshader',
    );
    const materialNode = doc.addMaterialNode(
      doc.createValidChildName('M_Default'),
    );
    const surfaceShaderInput = materialNode.addInput(
      'surfaceshader',
      'surfaceshader',
    );
    surfaceShaderInput.setConnectedNode(surfaceNode);
    doc.addLook('L_Default');
  }

  setAssignMaterial(
    assignName: string,
    geomName: string,
    materialName: string = 'M_Default',
    lookName: string = 'L_Default',
  ): void {
    const doc = this.materialXWasmService.getDocument;
    if (!doc) {
      throw new Error('MaterialX document not available');
    }

    let look = doc.getLook(lookName);
    if (!look) {
      look = doc.addLook(lookName);
    }

    let materialAssign = null;
    try {
      materialAssign = look.getMaterialAssign(assignName);
    } catch (_) {
      materialAssign = null;
    }
    if (!materialAssign) {
      materialAssign = look.addMaterialAssign(assignName);
    }

    if (typeof materialAssign.setGeom === 'function') {
      materialAssign.setGeom(geomName);
    }
    if (typeof materialAssign.setMaterial === 'function') {
      materialAssign.setMaterial(materialName);
    }
  }

  removeMaterialAssign(
    assignName: string,
    lookName: string = 'L_Default',
  ): void {
    const doc = this.materialXWasmService.getDocument;
    const look = doc.getLook(lookName);
    const materialAssign = look.getMaterialAssign(assignName);
    if (!materialAssign) {
      return;
    }
    look.removeMaterialAssign(assignName);
  }

  public makeAssignName(name: string, uuid: string): string {
    const safeUuid = uuid.replace(/[^a-zA-Z0-9_]/g, '_'); // strip invalid chars
    return `${name}_${safeUuid}`;
  }

  public makeGeomName(
    groupName: string,
    childName: string,
    uuid: string,
  ): string {
    return `/geo/${groupName}/${childName}_${uuid}`;
  }

  getMaterialElement(assignName: string, lookName: string = 'L_Default'): any {
    const mx = this.materialXWasmService.module;
    if (!mx) {
      throw new Error('Wasm module not initialized');
    }

    const doc = this.materialXWasmService.getDocument;
    if (!doc) return;

    const look = doc.getLook(lookName);
    if (!look) return;

    const assign = (() => {
      try {
        return look.getMaterialAssign(assignName);
      } catch (_) {
        return null;
      }
    })();

    if (!assign) return;

    const material = (() => {
      try {
        return assign.getReferencedMaterial();
      } catch (_) {
        return null;
      }
    })();

    if (!material) return;

    if (!doc.validate()) {
      console.warn('MaterialX document validation failed');
      return;
    }

    return this.findShaderElement(material);
  }

  generateShaderMaterial(elem: any): THREE.RawShaderMaterial {
    const mx = this.materialXWasmService.module;
    if (!mx) {
      throw new Error('Wasm module not initialized');
    }

    if (!elem) {
      throw new Error('Material not found');
    }
    const gen = this.materialXWasmService.gen;
    const genContext = this.materialXWasmService.genContext;
    const isTransparent = mx.isTransparentSurface(elem, gen.getTarget());
    const options = genContext.getOptions();
    options.hwSrgbEncodeOutput = true;
    options.hwTransparency = isTransparent;
    // Always set to complete.
    // Can consider option to set to reduced as the parsing of large numbers of uniforms (e.g. on shading models)
    // can be quite expensive.
    options.shaderInterfaceType =
      mx.ShaderInterfaceType.SHADER_INTERFACE_COMPLETE;
    // options.shaderInterfaceType =
    //   mx.ShaderInterfaceType.SHADER_INTERFACE_REDUCED;

    const shader = gen.generate(elem.getNamePath(), elem, genContext);
    const fragmentShader = this.sanitizeShader(shader.getSourceCode('pixel'));
    const vertexShader = this.sanitizeShader(shader.getSourceCode('vertex'));
    const textureLoader = new THREE.TextureLoader();
    const flipV = this.sceneCoreService.getFlipGeometryV;
    const uniforms = {
      ...this.materialXUniformService.getUniformValues(
        shader.getStage('vertex'),
        textureLoader,
        '',
        flipV,
      ),
      ...this.materialXUniformService.getUniformValues(
        shader.getStage('pixel'),
        textureLoader,
        '',
        flipV,
      ),
    };

    const lights = this.materialXLightsService.getLights;
    const lightData = this.materialXLightsService.getLightData;
    const radianceTexture = this.materialXLightsService.getRadianceTexture;
    const irradianceTexture = this.materialXLightsService.getIrradianceTexture;

    Object.assign(uniforms, {
      u_numActiveLightSources: { value: lights.length },
      u_lightData: { value: lightData },
      u_envMatrix: { value: this.materialXLightsService.getLightRotation() },
      u_envRadiance: { value: radianceTexture },
      u_envRadianceMips: {
        value:
          Math.trunc(
            Math.log2(
              Math.max(
                radianceTexture.image.width,
                radianceTexture.image.height,
              ),
            ),
          ) + 1,
      },
      u_envRadianceSamples: { value: 16 },
      u_envIrradiance: { value: irradianceTexture },
      u_refractionEnv: { value: true },
    });
    this.getValidationLog(mx, this.materialXWasmService.getDocument);
    return new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms,
      vertexShader,
      fragmentShader,
      transparent: isTransparent,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneMinusSrcAlphaFactor,
      blendDst: THREE.SrcAlphaFactor,
      side: THREE.DoubleSide,
      name: elem.getName(),
      userData: {
        isUserAsset: false,
        __viewport: true,
      },
    });
  }

  /**
   * Since latest version of ThreeJS adds its own version label in glsl,
   * resulting in conflict errors, it must be removed from the materialx generated glsl shader files
   */
  public sanitizeShader(src: string): string {
    return src.replace(/^#version\s+300\s+es\s*\n/, '');
  }

  private getAllShaderInputs(
    material: any,
  ): Array<{ shaderElem: any; shaderType: string }> {
    const shaderTypes = [
      'surfaceshader',
      'volumeshader',
      'displacementshader',
      'lightshader',
    ];
    const availableShaders: Array<{ shaderElem: any; shaderType: string }> = [];

    for (const shaderType of shaderTypes) {
      const shaderInput = material.getInput(shaderType);
      if (shaderInput) {
        const shaderElem = shaderInput.getConnectedNode();
        if (shaderElem) {
          availableShaders.push({ shaderElem, shaderType });
        }
      }
    }

    return availableShaders;
  }

  public updateShaderForGeometry(
    assignName: string,
    currentUuid: string,
    lookName: string = 'L_Default',
  ): void {
    const elem = this.getMaterialElement(assignName, lookName);
    this.getValidationLog(
      this.materialXWasmService.module,
      this.materialXWasmService.getDocument,
    );
    if (!elem || !currentUuid) return;

    const category = elem.getCategory();

    if (category === 'dot' && !elem.getChild('in')?.getConnectedNode()) {
      return;
    }
    if (category !== 'mix') {
      const rawShaderMaterial = this.generateShaderMaterial(elem);
      rawShaderMaterial.userData['isUserAsset'] = false;
      rawShaderMaterial.userData['__viewport'] = true;
      const obj = this.sceneCoreService.scene.getObjectByProperty(
        'uuid',
        currentUuid,
      );
      if (obj instanceof THREE.Mesh) {
        obj.material = rawShaderMaterial;
      }
      this.sceneCoreService.render();
    }
  }

  public findShaderElement(material: any): any {
    const allShaders = this.getAllShaderInputs(material);

    if (allShaders.length === 0) {
      return;
    }

    // For now, prioritize surface shader, but you could combine multiple shaders
    const primaryShader =
      allShaders.find((s) => s.shaderType === 'surfaceshader') || allShaders[0];

    return primaryShader.shaderElem;
  }

  getValidationLog(mx: any, doc: any): void {
    console.log('Final XML String:', mx.writeToXmlString(doc));
    if (!doc.validate()) {
      throw new Error('Invalid doc');
    } else {
      console.log('Valid doc');
    }
  }
}
