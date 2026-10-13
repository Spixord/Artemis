import { inject, Injectable } from '@angular/core';
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';

import { MaterialXWasmService } from '@core/domains/materialx/services/materialx-wasm.service';
import { MaterialXLightsService } from '@core/domains/materialx/services/materialx-lights.service';
import { MaterialXUniformService } from '@core/domains/materialx/services/materialx-uniforms.service';
import { ObjectSelectionService } from '@services/selection/object-selection.service';
import { SceneCoreService } from '@services/scene/scene-core.service';
import { createMxWgslMaterial } from '@core/domains/materialx/services/mxtsladapter';
import { buildWgslManifest } from '@core/domains/materialx/services/wgslmanifest';
import { WasmMaterialsApiService } from '@services/core/wasm/api/wasm-materials-api.service';

export type WgslManifestBinding = {
    stage: string;
    group: number;
    binding: number;
    name: string;
    type: string;
    role: 'uniform' | 'host' | 'texture' | 'sampler' | 'lightData';
    value?: number | boolean | number[] | null;
    key?: string;
};

export type WgslManifestEntryParamMember = {
    name: string;
    type: string;
};

export type WgslManifestEntryParam = {
    name: string;
    type: string;
    members: WgslManifestEntryParamMember[];
};

export type WgslManifest = {
    entry: {
        vertex: string;
        pixel: string;
    };
    output: string;
    entryParams: WgslManifestEntryParam[];
    bindings: WgslManifestBinding[];
};

@Injectable({
    providedIn: 'root',
})
export class MaterialxRenderService {
    private readonly materialXWasmService = inject(MaterialXWasmService);
    private readonly materialXLightsService = inject(MaterialXLightsService);
    private readonly materialXUniformService = inject(MaterialXUniformService);
    private readonly sceneCoreService = inject(SceneCoreService);
    private readonly objectSelectionService = inject(ObjectSelectionService);
    private readonly wasmMaterialsApiService = inject(WasmMaterialsApiService);

    private readonly materialCache = new Map<string, THREE.NodeMaterial>();

    get materialXCache(): Map<string, THREE.NodeMaterial> {
        return this.materialCache;
    }

    getRenderer(): THREE.WebGPURenderer {
        return this.sceneCoreService.renderer;
    }

    generateShaderMaterial(elem: any): THREE.NodeMaterial | null {
        if (!elem) {
            console.error('[MaterialXRender] generateShaderMaterial: elem is null');
            return null;
        }

        const mx = this.materialXWasmService.module;

        if (!mx) {
            throw new Error('Wasm module not initialized');
        }

        const gen = this.materialXWasmService.gen;
        const genContext = this.materialXWasmService.genContext;

        const isTransparent = mx.isTransparentSurface(elem, gen.getTarget());

        const options = genContext.getOptions();

        options.hwSrgbEncodeOutput = true;
        options.hwTransparency = isTransparent;
        options.shaderInterfaceType = mx.ShaderInterfaceType.SHADER_INTERFACE_COMPLETE;

        let shader: any;
        const elemNamePath = elem.getNamePath?.() ?? elem.getName?.() ?? 'UNKNOWN';

        try {
            shader = gen.generate(elemNamePath, elem, genContext);
        } catch (e: any) {
            console.error('[MaterialXRender] Shader generation failed:', e);

            if (typeof e === 'number') {
                try {
                    console.error(mx.getExceptionMessage(e));
                } catch {
                    /* ignore */
                }
            }

            throw e;
        }

        const pixelStage = shader.getStage('pixel');
        const wgsl = shader.getSourceCode('pixel');
        const manifest = buildWgslManifest(shader, wgsl) as WgslManifest;

        try {
            this.uploadGeneratedMaterial(wgsl, manifest);
        } catch (error) {
            console.error('[MaterialXRender] Failed to upload generated material to Rust:', error);
        }

        const lights = this.materialXLightsService.getLights ?? [];

        const lightData = this.materialXLightsService.getLightData ?? [];

        const radianceTexture = this.materialXLightsService.getRadianceTexture;

        const irradianceTexture = this.materialXLightsService.getIrradianceTexture;

        if (!radianceTexture || !lights.length) {
            console.warn('[MaterialXRender] Lighting is not ready', {
                radianceTexture: !!radianceTexture,
                lights: lights.length,
            });
        }

        const textureLoader = new THREE.TextureLoader();

        const materialTextures = this.materialXUniformService.collectMaterialTextures(pixelStage, textureLoader);

        const material = createMxWgslMaterial({
            THREE,
            TSL,
            wgsl,
            manifest,
            textures: materialTextures,
            light: lights[0]
                ? {
                      direction: this.materialXLightsService.getLightData?.[0]?.direction,
                      color: this.materialXLightsService.getLightData?.[0]?.color,
                  }
                : null,
            lightData,
            numLights: lights.length,
            environment: radianceTexture
                ? {
                      radiance: radianceTexture,
                      irradiance: irradianceTexture,
                      matrix: this.materialXLightsService.getLightRotation(),
                      mips:
                          Math.trunc(Math.log2(Math.max(radianceTexture.image.width, radianceTexture.image.height))) +
                          1,
                      samples: 16,
                      intensity: 1,
                  }
                : null,
        });

        material.transparent = isTransparent;
        material.side = THREE.DoubleSide;
        material.name = elem.getName();
        material.userData['__viewport'] = true;

        return material;
    }

    buildMaterialForMesh(child: THREE.Mesh, groupName: string, lookName = 'L_Default', currentMode = 'material'): void {
        const doc = this.materialXWasmService.getDocument;

        if (!doc) {
            return;
        }

        const message: any = {};

        if (!doc.validate(message)) {
            console.error(message.message);
            return;
        }

        const assignName = this.makeAssignName(child.name, child.uuid);

        let materialAssign = this.getAssignMaterial(doc, assignName, lookName);

        if (!materialAssign) {
            materialAssign = this.getAssignMaterial(doc, groupName, lookName);
        }

        const materialName = materialAssign ? materialAssign.getMaterial() : 'M_Default';

        if (materialName && this.materialCache.has(materialName)) {
            this.loadMaterial(this.materialCache.get(materialName)!, child, currentMode);
            return;
        }

        if (!materialAssign) {
            const geomPath = `/geo/${groupName}/*`;

            this.setAssignMaterial(doc, groupName, geomPath, materialName, lookName);

            materialAssign = this.getAssignMaterial(doc, groupName, lookName);
        }

        const elem = this.getMaterialElement(materialAssign);

        if (!elem) {
            return;
        }

        const nodeMaterial = this.generateShaderMaterial(elem);

        if (!nodeMaterial) {
            return;
        }

        this.loadMaterial(nodeMaterial, child, currentMode);

        this.materialCache.set(materialName, child.userData['MaterialX']);
    }

    updateShaderForGeometry(obj: THREE.Mesh, currentMode = 'solid', lookName = 'L_Default'): void {
        const doc = this.materialXWasmService.getDocument;

        if (!obj || !doc?.validate()) {
            return;
        }

        const [assignName, materialName, materialAssign] = this.getAssignNameAndMaterialName(
            doc,
            obj,
            this.objectSelectionService.selectedGroupName,
            lookName,
        );

        if (materialName === 'M_Default' && this.materialCache.has(materialName)) {
            this.loadMaterial(this.materialCache.get(materialName)!, obj, currentMode);
            return;
        }

        const elem = this.getMaterialElement(materialAssign);

        if (!elem) {
            return;
        }

        const category = elem.getCategory();

        if (category === 'dot' && !elem.getChild('in')?.getConnectedNode()) {
            return;
        }

        if (category !== 'mix') {
            const nodeMaterial = this.generateShaderMaterial(elem);

            if (!nodeMaterial) {
                return;
            }

            nodeMaterial.userData['__viewport'] = true;

            this.loadMaterial(nodeMaterial, obj, currentMode);

            this.materialCache.set(materialName, obj.userData['MaterialX']);

            void this.sceneCoreService.render();
        }
    }

    setAssignMaterial(
        doc: any,
        assignName: string,
        geomName: string,
        materialName = 'M_Default',
        lookName = 'L_Default',
    ): void {
        let materialAssign = this.getAssignMaterial(doc, assignName, lookName);

        if (!materialAssign) {
            const look = doc.getLook(lookName);

            if (!look) {
                throw new Error(`[MaterialXRender] Look "${lookName}" not found`);
            }

            materialAssign = look.addMaterialAssign(assignName);
        }

        if (typeof materialAssign.setGeom === 'function') {
            materialAssign.setGeom(geomName);
        }

        if (typeof materialAssign.setMaterial === 'function') {
            materialAssign.setMaterial(materialName);
        }
    }

    removeMaterialAssign(doc: any, assignName: string, lookName = 'L_Default'): void {
        const materialAssign = this.getAssignMaterial(doc, assignName, lookName);

        if (!materialAssign) {
            return;
        }

        const look = doc.getLook(lookName);

        if (look) {
            look.removeMaterialAssign(assignName);
        }
    }

    getAssignMaterial(doc: any, assignName: string, lookName = 'L_Default'): any {
        const look = doc.getLook(lookName);

        if (!look) {
            return null;
        }

        return look.getMaterialAssign(assignName);
    }

    getMaterialElement(assignMaterial: any): any {
        if (!assignMaterial) {
            return null;
        }

        const material = assignMaterial.getReferencedMaterial();

        if (!material) {
            return null;
        }

        return this.findShaderElement(material);
    }

    findShaderElement(material: any): any {
        const shaderTypes = ['surfaceshader', 'volumeshader', 'displacementshader', 'lightshader'];

        const availableShaders: {
            shaderElem: any;
            shaderType: string;
        }[] = [];

        for (const shaderType of shaderTypes) {
            const shaderInput = material.getInput(shaderType);

            if (!shaderInput) {
                continue;
            }

            const shaderElem = shaderInput.getConnectedNode();

            if (shaderElem) {
                availableShaders.push({
                    shaderElem,
                    shaderType,
                });
            }
        }

        if (!availableShaders.length) {
            return null;
        }

        return (availableShaders.find((shader) => shader.shaderType === 'surfaceshader') ?? availableShaders[0])
            .shaderElem;
    }

    setBlendMode(
        mesh: THREE.Mesh,
        blendMode: 'opaque' | 'alpha_blend' | 'alpha_clip' | 'alpha_hashed' | 'additive' | 'multiply',
        currentMode = 'solid',
    ): void {
        const material = mesh.userData['MaterialX'] as THREE.NodeMaterial | undefined;

        if (!material) {
            return;
        }

        switch (blendMode) {
            case 'opaque':
                material.transparent = false;
                material.alphaTest = 0;
                material.blending = THREE.NormalBlending;
                material.depthWrite = true;
                break;

            case 'alpha_blend':
                material.transparent = true;
                material.alphaTest = 0;
                material.blending = THREE.NormalBlending;
                material.blendEquation = THREE.AddEquation;
                material.blendSrc = THREE.SrcAlphaFactor;
                material.blendDst = THREE.OneMinusSrcAlphaFactor;
                material.depthWrite = false;
                break;

            case 'alpha_clip':
                material.transparent = false;
                material.alphaTest = 0.5;
                material.blending = THREE.NormalBlending;
                material.depthWrite = true;
                break;

            case 'alpha_hashed':
                material.transparent = true;
                material.alphaTest = 0;
                material.blending = THREE.NormalBlending;
                material.depthWrite = true;
                break;

            case 'additive':
                material.transparent = true;
                material.alphaTest = 0;
                material.blending = THREE.AdditiveBlending;
                material.depthWrite = false;
                break;

            case 'multiply':
                material.transparent = true;
                material.alphaTest = 0;
                material.blending = THREE.MultiplyBlending;
                material.depthWrite = false;
                break;
        }

        if (currentMode === 'material') {
            if (mesh.material) {
                this.disposeMaterial(mesh);
            }

            mesh.material = material;
            mesh.material.needsUpdate = true;
        }

        void this.sceneCoreService.render();
    }

    clearCaches(): void {
        this.materialCache.clear();
    }

    disposeMaterial(mesh: THREE.Mesh): void {
        if (!mesh.material) {
            return;
        }

        if (Array.isArray(mesh.material)) {
            mesh.material.forEach((material) => {
                material.dispose();
            });
        } else {
            mesh.material.dispose();
        }
    }

    private loadMaterial(nodeMaterial: THREE.NodeMaterial, child: THREE.Mesh, currentMode = 'solid'): void {
        const material = nodeMaterial;

        material.userData['mxArgs'] = nodeMaterial.userData?.['mxArgs'];

        if (currentMode === 'material') {
            if (child.material !== nodeMaterial) {
                this.disposeMaterial(child);
            }

            child.material = material;
            child.material.needsUpdate = true;
        }

        child.userData['MaterialX'] = material;
    }

    private getAssignNameAndMaterialName(
        doc: any,
        child: THREE.Mesh,
        groupName: string,
        lookName = 'L_Default',
    ): [string, string, any] {
        let assignName = this.makeAssignName(child.name, child.uuid);

        let materialAssign = this.getAssignMaterial(doc, assignName, lookName);

        if (!materialAssign && groupName) {
            assignName = groupName;

            materialAssign = this.getAssignMaterial(doc, assignName, lookName);
        }

        const materialName = materialAssign ? materialAssign.getMaterial() : 'M_Default';

        return [assignName, materialName, materialAssign];
    }

    makeAssignName(name: string, uuid: string): string {
        const safeUuid = uuid.replace(/[^a-zA-Z0-9_]/g, '_');

        return `${name}_${safeUuid}`;
    }

    makeGeomName(groupName: string, childName: string, uuid: string): string {
        return `/geo/${groupName}/${childName}_${uuid}`;
    }

    private uploadGeneratedMaterial(wgsl: string, manifest: WgslManifest): void {
        this.wasmMaterialsApiService.uploadMaterialShader(0, wgsl, JSON.stringify(manifest));

        for (const binding of manifest.bindings) {
            if (binding.role !== 'uniform') {
                continue;
            }

            if (binding.value === null) {
                continue;
            }

            const norm = binding.type.replace(/\s/g, '');

            if (norm === 'f32') {
                if (typeof binding.value === 'number') {
                    this.wasmMaterialsApiService.updateMaterialUniformF32(0, binding.name, binding.value);
                }
            } else if (norm === 'vec3<f32>' || norm === 'vec3f') {
                if (Array.isArray(binding.value) && binding.value.length === 3) {
                    this.wasmMaterialsApiService.updateMaterialUniformVec3(
                        0,
                        binding.name,
                        binding.value as [number, number, number],
                    );
                }
            }
        }

        this.uploadMaterialXLighting(0);
        this.uploadMaterialXViewPosition(0);
        this.uploadMaterialXEnvironmentTextures(0);
    }

    private packMaterialXLightData(
        lightData: {
            type?: number;
            light_type?: number;
            direction?: THREE.Vector3 | number[];
            color?: THREE.Vector3 | THREE.Color | number[];
            intensity?: number;
        }[],
    ): Uint8Array {
        const LIGHT_STRIDE_BYTES = 48;
        const buffer = new ArrayBuffer(lightData.length * LIGHT_STRIDE_BYTES);
        const view = new DataView(buffer);

        for (let i = 0; i < lightData.length; i++) {
            const light = lightData[i];
            const base = i * LIGHT_STRIDE_BYTES;

            const lightType = typeof light.type === 'number' ? light.type : 1;

            let direction: [number, number, number];

            if (light.direction instanceof THREE.Vector3) {
                direction = [light.direction.x, light.direction.y, light.direction.z];
            } else if (Array.isArray(light.direction)) {
                direction = [light.direction[0] ?? 0, light.direction[1] ?? 0, light.direction[2] ?? 0];
            } else {
                direction = [0, -1, 0];
            }

            let color: [number, number, number];

            if (light.color instanceof THREE.Color) {
                color = [light.color.r, light.color.g, light.color.b];
            } else if (light.color instanceof THREE.Vector3) {
                color = [light.color.x, light.color.y, light.color.z];
            } else if (Array.isArray(light.color)) {
                color = [light.color[0] ?? 1, light.color[1] ?? 1, light.color[2] ?? 1];
            } else {
                color = [1, 1, 1];
            }

            const intensity = typeof light.intensity === 'number' ? light.intensity : 1;

            view.setInt32(base, lightType, true);

            view.setFloat32(base + 16, direction[0], true);
            view.setFloat32(base + 20, direction[1], true);
            view.setFloat32(base + 24, direction[2], true);

            view.setFloat32(base + 32, color[0], true);
            view.setFloat32(base + 36, color[1], true);
            view.setFloat32(base + 40, color[2], true);

            view.setFloat32(base + 44, intensity, true);
        }

        return new Uint8Array(buffer);
    }

    private packHalfFloatRGBA(data: Float32Array): Uint8Array {
        const half = new Uint16Array(data.length);

        for (let i = 0; i < data.length; i++) {
            half[i] = THREE.DataUtils.toHalfFloat(data[i]);
        }

        return new Uint8Array(half.buffer);
    }

    private uploadMaterialXLighting(materialId: number): void {
        const lights = this.materialXLightsService.getLights ?? [];

        const lightData = this.materialXLightsService.getLightData ?? [];

        const radianceTexture = this.materialXLightsService.getRadianceTexture;

        this.wasmMaterialsApiService.updateMaterialLightCount(materialId, lights.length);

        if (lightData.length > 0) {
            this.wasmMaterialsApiService.updateMaterialLightData(materialId, this.packMaterialXLightData(lightData));
        }

        const envMatrix = this.materialXLightsService.getLightRotation();

        this.wasmMaterialsApiService.updateMaterialEnvMatrix(materialId, this.toEnvMatrixArray(envMatrix));

        this.wasmMaterialsApiService.updateMaterialEnvIntensity(materialId, 1);

        const radianceMips = radianceTexture
            ? Math.trunc(Math.log2(Math.max(radianceTexture.image.width, radianceTexture.image.height))) + 1
            : 1;

        this.wasmMaterialsApiService.updateMaterialEnvMips(materialId, radianceMips);

        this.wasmMaterialsApiService.updateMaterialEnvSamples(materialId, 16);

        this.wasmMaterialsApiService.updateMaterialRefractionTwoSided(materialId, false);
    }

    private uploadMaterialXViewPosition(materialId: number): void {
        const camera = this.sceneCoreService.camera;

        if (!camera) {
            return;
        }

        this.wasmMaterialsApiService.updateMaterialViewPosition(materialId, [
            camera.position.x,
            camera.position.y,
            camera.position.z,
        ]);
    }

    private uploadMaterialXEnvironmentTextures(materialId: number): void {
        const radianceTexture = this.materialXLightsService.getRadianceTexture;

        const irradianceTexture = this.materialXLightsService.getIrradianceTexture;

        if (radianceTexture?.image?.data instanceof Float32Array) {
            this.wasmMaterialsApiService.updateMaterialTextureRgba16f(
                materialId,
                'u_envRadiance_texture',
                this.packHalfFloatRGBA(radianceTexture.image.data),
                radianceTexture.image.width,
                radianceTexture.image.height,
            );
        }

        if (irradianceTexture?.image?.data instanceof Float32Array) {
            this.wasmMaterialsApiService.updateMaterialTextureRgba16f(
                materialId,
                'u_envIrradiance_texture',
                this.packHalfFloatRGBA(irradianceTexture.image.data),
                irradianceTexture.image.width,
                irradianceTexture.image.height,
            );
        }
    }

    private toEnvMatrixArray(matrix: THREE.Matrix4 | THREE.Matrix4Tuple): number[] {
        return Array.isArray(matrix) ? matrix : matrix.toArray();
    }
}
