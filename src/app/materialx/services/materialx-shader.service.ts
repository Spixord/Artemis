import { inject, Injectable } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';
import { MaterialXWasmService } from '@app/materialx/services/materialx-wasm.service';
import * as THREE from 'three';
import { MaterialXLightsService } from '@app/materialx/services/materialx-lights.service';
import { SceneCoreService } from '@services/scene-core.service';
import { MaterialXUniformService } from '@app/materialx/services/materialx-uniforms.service';

@Injectable({
  providedIn: 'root',
})
export class MaterialXShaderService {
  private rawShaderMaterialSubject =
    new BehaviorSubject<THREE.RawShaderMaterial | null>(null);

  private readonly materialXWasmService = inject(MaterialXWasmService);
  private readonly materialXLightsService = inject(MaterialXLightsService);
  private readonly materialXUniformService = inject(MaterialXUniformService);
  private readonly sceneCoreService = inject(SceneCoreService);

  public get rawShaderMaterial(): THREE.RawShaderMaterial | null {
    return this.rawShaderMaterialSubject.value;
  }

  public setRawShaderMaterial(elem: any): void {
    this.rawShaderMaterialSubject.next(this.generateShaderMaterial(elem));
  }

  public get rawShaderMaterial$(): Observable<THREE.RawShaderMaterial | null> {
    return this.rawShaderMaterialSubject.asObservable();
  }

  getDefaultMaterial(geoName: string): THREE.RawShaderMaterial {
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
    const look = doc.addLook('L_Default');
    const materialAssign = look.addMaterialAssign(geoName);
    materialAssign.setGeom(geoName);
    materialAssign.setMaterial('M_Default');
    const getlook = doc.getLook('L_Default');
    const assign = getlook.getMaterialAssign(geoName);

    const surfacematerial = assign.getReferencedMaterial();

    // surfacematerial has an input "surfaceshader" → resolve to shader elem
    const shaderInput = surfacematerial.getInput('surfaceshader');
    const shaderElem = shaderInput?.getConnectedNode();

    return this.generateShaderMaterial(shaderElem);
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

  public updateShaderForGeometry(geometryName: string): void {
    const doc = this.materialXWasmService.getDocument;
    const look = doc.getLook('L_Default');
    const assign = look.getMaterialAssign(geometryName);
    const material = assign.getReferencedMaterial();
    this.getValidationLog(this.materialXWasmService.module, doc);
    if (!material || !doc.validate()) {
      return;
    }

    const allShaders = this.getAllShaderInputs(material);

    if (allShaders.length === 0) {
      return;
    }

    // For now, prioritize surface shader, but you could combine multiple shaders
    const primaryShader =
      allShaders.find((s) => s.shaderType === 'surfaceshader') || allShaders[0];

    const elem = primaryShader.shaderElem;
    const category = elem.getCategory();

    if (category === 'dot' && !elem.getChild('in')?.getConnectedNode()) {
      return;
    }
    if (category !== 'mix') {
      this.setRawShaderMaterial(elem);
    }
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
