import { inject, Injectable } from '@angular/core';
import { MaterialXWasmService } from '@core/domains/materialx/services/materialx-wasm.service';
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { VisibilityService } from '@services/visibility-service';
import { MaterialXLightsService } from '@core/domains/materialx/services/materialx-lights.service';
import { SceneCoreService } from '@services/scene/scene-core.service';
import { MaterialXUniformService } from '@core/domains/materialx/services/materialx-uniforms.service';
import { ObjectSelectionService } from '@services/selection/object-selection.service';
import { ShaderBallUtilsService } from '@core/domains/materialx/services/shader-ball-utils.service';
import { createMxWgslMaterial } from '@core/domains/materialx/services/mxtsladapter';
import { WasmLoaderService } from '@services/core/wasm-loader.service';
import { buildWgslManifest } from '@core/domains/materialx/services/wgslmanifest';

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
    entry: { vertex: string; pixel: string };
    output: string;
    entryParams: WgslManifestEntryParam[];
    bindings: WgslManifestBinding[];
};

@Injectable({
    providedIn: 'root',
})
export class MaterialXShaderService {
    private shaderBallMesh!: THREE.Mesh;
    private materialCache = new Map<string, THREE.NodeMaterial>();

    private readonly materialXWasmService = inject(MaterialXWasmService);
    private readonly materialXLightsService = inject(MaterialXLightsService);
    private readonly materialXUniformService = inject(MaterialXUniformService);
    private readonly sceneCoreService = inject(SceneCoreService);
    private readonly shaderBallUtilsService = inject(ShaderBallUtilsService);
    private readonly objectSelectionService = inject(ObjectSelectionService);
    private readonly visibilityService = inject(VisibilityService);
    private readonly wasmLoaderService = inject(WasmLoaderService);

    get currentMaterial$() {
        return this.materialXUniformService.currentMeshSubject.asObservable();
    }

    setCurrentMesh(mesh: THREE.Mesh): void {
        this.materialXUniformService.currentMeshSubject.next(mesh);
    }

    get getCurrentMesh() {
        return this.materialXUniformService.currentMeshSubject.value;
    }

    get shaderBall(): THREE.Mesh {
        return this.shaderBallMesh;
    }

    setShaderBall(mesh: THREE.Mesh): void {
        this.shaderBallMesh = mesh;
    }

    get materialXCache(): Map<string, THREE.NodeMaterial> {
        return this.materialCache;
    }

    setAssignMaterial(assignName: string, geomName: string, materialName = 'M_Default', lookName = 'L_Default'): void {
        const doc = this.materialXWasmService.getDocument;
        let materialAssign = this.getAssignMaterial(doc, assignName, lookName);
        if (!materialAssign) {
            const look = doc.getLook(lookName);
            materialAssign = look.addMaterialAssign(assignName);
        }

        if (typeof materialAssign.setGeom === 'function') {
            materialAssign.setGeom(geomName);
        }
        if (typeof materialAssign.setMaterial === 'function') {
            materialAssign.setMaterial(materialName);
        }
    }

    removeMaterialAssign(assignName: string, lookName = 'L_Default'): void {
        const doc = this.materialXWasmService.getDocument;
        const materialAssign = this.getAssignMaterial(doc, assignName, lookName);
        if (!materialAssign) {
            return;
        }
        const look = doc.getLook(lookName);
        look.removeMaterialAssign(assignName);
    }

    makeAssignName(name: string, uuid: string): string {
        const safeUuid = uuid.replace(/[^a-zA-Z0-9_]/g, '_'); // strip invalid chars
        return `${name}_${safeUuid}`;
    }

    makeGeomName(groupName: string, childName: string, uuid: string): string {
        return `/geo/${groupName}/${childName}_${uuid}`;
    }

    getAssignMaterial(doc: any, assignName: string, lookName = 'L_Default') {
        const look = doc.getLook(lookName);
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
                direction = [light.direction[0], light.direction[1], light.direction[2]];
            } else {
                direction = [0, -1, 0];
            }

            let color: [number, number, number];

            if (light.color instanceof THREE.Color) {
                color = [light.color.r, light.color.g, light.color.b];
            } else if (light.color instanceof THREE.Vector3) {
                color = [light.color.x, light.color.y, light.color.z];
            } else if (Array.isArray(light.color)) {
                color = [light.color[0], light.color[1], light.color[2]];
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

    private toEnvMatrixArray(matrix: THREE.Matrix4 | THREE.Matrix4Tuple): number[] {
        return Array.isArray(matrix) ? matrix : matrix.toArray();
    }

    private uploadMaterialXLighting(materialId: number): void {
        const lights = this.materialXLightsService.getLights ?? [];
        const lightData = this.materialXLightsService.getLightData ?? [];
        const radianceTexture = this.materialXLightsService.getRadianceTexture;

        this.wasmLoaderService.updateMaterialLightCount(materialId, lights.length);

        if (lightData.length > 0) {
            this.wasmLoaderService.updateMaterialLightData(materialId, this.packMaterialXLightData(lightData));
        }

        const envMatrix = this.materialXLightsService.getLightRotation();
        this.wasmLoaderService.updateMaterialEnvMatrix(materialId, this.toEnvMatrixArray(envMatrix));
        this.wasmLoaderService.updateMaterialEnvIntensity(materialId, 1.0);

        const radianceMips = radianceTexture
            ? Math.trunc(Math.log2(Math.max(radianceTexture.image.width, radianceTexture.image.height))) + 1
            : 1;

        this.wasmLoaderService.updateMaterialEnvMips(materialId, radianceMips);
        this.wasmLoaderService.updateMaterialEnvSamples(materialId, 16);
        this.wasmLoaderService.updateMaterialRefractionTwoSided(materialId, false);

        this.wasmLoaderService.debugDumpMaterial(0);
    }

    // ASSUMPTION: SceneCoreService exposes the active THREE.Camera as `.camera`.
    // I don't have that service's source — adjust the accessor if it's named differently.
    private uploadMaterialXViewPosition(materialId: number): void {
        const camera = this.sceneCoreService.camera;

        if (!camera) {
            return;
        }

        this.wasmLoaderService.updateMaterialViewPosition(materialId, [
            camera.position.x,
            camera.position.y,
            camera.position.z,
        ]);
    }

    private packHalfFloatRGBA(data: Float32Array): Uint8Array {
        const half = new Uint16Array(data.length);

        for (let i = 0; i < data.length; i++) {
            half[i] = THREE.DataUtils.toHalfFloat(data[i]);
        }

        return new Uint8Array(half.buffer);
    }

    // Radiance/irradiance need a real float texture path, not the rgba8 one used
    // for graph-supplied textures — see updateMaterialTextureRgba16f.
    private uploadMaterialXEnvironmentTextures(materialId: number): void {
        const radianceTexture = this.materialXLightsService.getRadianceTexture;
        const irradianceTexture = this.materialXLightsService.getIrradianceTexture;

        if (radianceTexture?.image?.data instanceof Float32Array) {
            this.wasmLoaderService.updateMaterialTextureRgba16f(
                materialId,
                'u_envRadiance_texture',
                this.packHalfFloatRGBA(radianceTexture.image.data),
                radianceTexture.image.width,
                radianceTexture.image.height,
            );
        }

        if (irradianceTexture?.image?.data instanceof Float32Array) {
            this.wasmLoaderService.updateMaterialTextureRgba16f(
                materialId,
                'u_envIrradiance_texture',
                this.packHalfFloatRGBA(irradianceTexture.image.data),
                irradianceTexture.image.width,
                irradianceTexture.image.height,
            );
        }
    }

    /**
     * Generates a WebGPU-compatible NodeMaterial from a MaterialX shader element.
     * Replaces the old RawShaderMaterial/GLSL path: the WgslShaderGenerator emits WGSL +
     * a reflection manifest, and mxtsladapter reshapes that into a TSL wgslFn material.
     */
    generateShaderMaterial(elem: any): THREE.NodeMaterial | null {
        if (!elem) {
            console.error('[MaterialX] generateShaderMaterial: elem is null');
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
            console.error('Raw exception:', e);

            if (typeof e === 'number') {
                try {
                    console.error(mx.getExceptionMessage(e));
                } catch {}
            }

            throw e;
        }

        const pixelStage = shader.getStage('pixel');
        const wgsl = shader.getSourceCode('pixel');
        const manifest = buildWgslManifest(shader, wgsl) as WgslManifest;

        try {
            this.wasmLoaderService.uploadMaterialShader(0, wgsl, JSON.stringify(manifest));
            for (const binding of manifest.bindings) {
                if (binding.role !== 'uniform') {
                    continue;
                } // skip host/texture/sampler/lightData
                if (binding.value === null) {
                    continue;
                }

                const norm = binding.type.replace(/\s/g, '');

                if (norm === 'f32') {
                    if (typeof binding.value === 'number') {
                        console.log(binding.name, binding.value);
                        this.wasmLoaderService.updateMaterialUniformF32(0, binding.name, binding.value);
                    }
                } else if (norm === 'vec3<f32>' || norm === 'vec3f') {
                    if (Array.isArray(binding.value) && binding.value.length === 3) {
                        console.log(binding.name, binding.value);
                        this.wasmLoaderService.updateMaterialUniformVec3(
                            0,
                            binding.name,
                            binding.value as [number, number, number],
                        );
                    }
                }
            }

            this.uploadMaterialXLighting(0);

            // Camera-dependent host state.
            this.uploadMaterialXViewPosition(0);

            // Float env textures (separate path — see updateMaterialTextureRgba16f).
            this.uploadMaterialXEnvironmentTextures(0);
        } catch (error) {
            console.error(`[MaterialX] Failed to upload to Rust:`, error);
        }

        const lights = this.materialXLightsService.getLights;
        const lightData = this.materialXLightsService.getLightData;
        const radianceTexture = this.materialXLightsService.getRadianceTexture;
        const irradianceTexture = this.materialXLightsService.getIrradianceTexture;

        if (!radianceTexture || !lights?.length) {
            console.warn(
                '[MaterialX] generateShaderMaterial: lighting not ready — ' +
                    `radianceTexture=${!!radianceTexture} lights=${lights?.length ?? 0}`,
            );
        }

        const textureLoader = new THREE.TextureLoader();
        const materialTextures = this.materialXUniformService.collectMaterialTextures(pixelStage, textureLoader);

        const material = createMxWgslMaterial({
            THREE,
            TSL,
            wgsl,
            manifest,
            textures: materialTextures,
            light: lights?.[0]
                ? {
                      direction: this.materialXLightsService.getLightData?.[0]?.direction,
                      color: this.materialXLightsService.getLightData?.[0]?.color,
                  }
                : null,
            lightData,
            numLights: lights?.length ?? 0,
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

    private getAllShaderInputs(material: any): { shaderElem: any; shaderType: string }[] {
        const shaderTypes = ['surfaceshader', 'volumeshader', 'displacementshader', 'lightshader'];
        const availableShaders: { shaderElem: any; shaderType: string }[] = [];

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

    updateShaderForGeometry(obj: THREE.Mesh, currentMode = 'solid', lookName = 'L_Default'): void {
        const doc = this.materialXWasmService.getDocument;
        if (!obj || !doc.validate()) {
            return;
        }

        const [assignName, materialName, materialAssign] = this.getAssignNameAndMaterialName(
            doc,
            obj,
            this.objectSelectionService.selectedGroupName,
            lookName,
        );

        if (materialName === 'M_Default' && this.materialXCache.has(materialName)) {
            this.loadMaterial(this.materialXCache.get(materialName)!, obj, currentMode);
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
            if (nodeMaterial) {
                nodeMaterial.userData['__viewport'] = true;
                this.loadMaterial(nodeMaterial, obj, currentMode);
                this.materialXCache.set(materialName, obj.userData['MaterialX'] as THREE.NodeMaterial);
                this.sceneCoreService.render();
            }
        }
    }

    disposeMaterial(child: THREE.Mesh): void {
        // Dispose old material if it exists
        if (child.material) {
            if (Array.isArray(child.material)) {
                child.material.forEach((mat) => mat.dispose());
            } else {
                child.material.dispose();
            }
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
        this.setCurrentMesh(child);
    }

    findShaderElement(material: any): any {
        const allShaders = this.getAllShaderInputs(material);

        if (allShaders.length === 0) {
            return;
        }

        // For now, prioritize surface shader, but you could combine multiple shaders
        const primaryShader = allShaders.find((s) => s.shaderType === 'surfaceshader') || allShaders[0];

        return primaryShader.shaderElem;
    }

    getAssignNameAndMaterialName(doc: any, child: THREE.Mesh, groupName: string, lookName = 'L_Default'): any[] {
        let assignName = this.makeAssignName(child.name, child.uuid);
        let materialAssign = this.getAssignMaterial(doc, assignName, lookName);

        if (!materialAssign) {
            assignName = `${groupName}`;
            materialAssign = this.getAssignMaterial(doc, assignName, lookName);
        }

        const materialName = materialAssign ? materialAssign.getMaterial() : 'M_Default';

        return [assignName, materialName, materialAssign];
    }

    buildMaterialForMesh(child: THREE.Mesh, groupName: string, lookName = 'L_Default', currentMode = 'material'): void {
        const doc = this.materialXWasmService.getDocument;
        const message: any = {};

        if (!doc.validate(message)) {
            console.error(message.message);
            console.log(this.materialXWasmService.module.writeToXmlString(doc));
            return;
        }

        const [assignName, materialName, materialAssign] = this.getAssignNameAndMaterialName(
            doc,
            child,
            groupName,
            lookName,
        );

        if (!materialAssign) {
            const geomPath = `/geo/${groupName}/*`;
            this.setAssignMaterial(assignName, geomPath, materialName, lookName);
        }

        if (materialName && this.materialXCache.has(materialName)) {
            this.loadMaterial(this.materialXCache.get(materialName)!, child, currentMode);
            return;
        }

        //Fallback if material is not cached
        const elem = this.getMaterialElement(this.getAssignMaterial(doc, assignName, lookName));
        const nodeMaterial = this.generateShaderMaterial(elem);

        if (nodeMaterial) {
            this.loadMaterial(nodeMaterial, child, currentMode);
            this.materialXCache.set(materialName, child.userData['MaterialX'] as THREE.NodeMaterial);
        }
    }

    async initDefaultConfig(): Promise<void> {
        const mx = this.materialXWasmService.module;
        const doc = this.materialXWasmService.getDocument;

        if (!mx || !doc) {
            throw new Error('Wasm module not initialized');
        }

        if (!doc.getLook('L_Default')) {
            doc.addLook('L_Default');
        }

        const surfaceNode = doc.addNode('standard_surface', 'surface', 'surfaceshader');

        const materialName = 'M_Default';
        const materialNode = doc.addMaterialNode(materialName);

        const surfaceShaderInput = materialNode.addInput('surfaceshader', 'surfaceshader');
        surfaceShaderInput.setConnectedNode(surfaceNode);

        const nodeMaterial = this.generateShaderMaterial(surfaceNode);
        if (nodeMaterial) {
            this.materialXCache.set(materialName, nodeMaterial);
        }
    }

    getValidationLog(mx = this.materialXWasmService.module, doc = this.materialXWasmService.getDocument): void {
        console.log('Final XML String:', mx.writeToXmlString(doc));
        const message: any = {};
        const isValid = doc.validate(message);
        if (!isValid) {
            console.log('Final XML String:', mx.writeToXmlString(doc));
            console.error('Validation Failed:', message.message);
        }
    }

    /**
     * Push updated environment lighting into every live material's bound TSL uniform
     * nodes. Materials built by createMxWgslMaterial expose their argument nodes on
     * material.userData.mxArgs, keyed by WGSL parameter name (see mxtsladapter).
     */
    updateEnvironmentUniforms(radianceTexture: any, irradianceTexture: any, lightData: any, lights: any): void {
        const envMatrix = this.materialXLightsService.getLightRotation();
        const radianceMips =
            Math.trunc(Math.log2(Math.max(radianceTexture.image.width, radianceTexture.image.height))) + 1;

        const updateMaterialUniforms = (material: THREE.NodeMaterial): void => {
            const args = material.userData?.['mxArgs'];
            if (!args) {
                return;
            }
            if (args['u_numActiveLightSources']) {
                args['u_numActiveLightSources'].value = lights.length;
            }
            if (args['u_envMatrix']) {
                args['u_envMatrix'].value = envMatrix;
            }
            if (args['u_envRadianceMips']) {
                args['u_envRadianceMips'].value = radianceMips;
            }
            if (args['u_envRadianceSamples']) {
                args['u_envRadianceSamples'].value = 16;
            }
            // Radiance/irradiance textures are bound as TSL texture() nodes at material
            // creation time; swapping the underlying THREE.Texture in place keeps the
            // existing binding valid without rebuilding the node graph.
            for (const key of ['u_envRadiance', 'u_envIrradiance']) {
                const node = args[key];
                if (node?.value instanceof THREE.Texture) {
                    node.value = key === 'u_envIrradiance' ? irradianceTexture : radianceTexture;
                }
            }
            material.needsUpdate = true;
        };

        this.materialCache.forEach((material) => updateMaterialUniforms(material));

        this.sceneCoreService.scene.traverse((child: any) => {
            if (child.isMesh) {
                if (child.material instanceof THREE.NodeMaterial) {
                    updateMaterialUniforms(child.material);
                }

                if (child.userData?.['MaterialX'] instanceof THREE.NodeMaterial) {
                    updateMaterialUniforms(child.userData['MaterialX']);
                }
            }
        });

        const shaderBall = this.shaderBall;
        if (shaderBall) {
            if (shaderBall.material instanceof THREE.NodeMaterial) {
                updateMaterialUniforms(shaderBall.material);
            }

            if (shaderBall.userData?.['MaterialX'] instanceof THREE.NodeMaterial) {
                updateMaterialUniforms(shaderBall.userData['MaterialX']);
            }
        }

        this.sceneCoreService.render();
    }

    async importHDRI(): Promise<void> {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.hdr';

        input.onchange = async (e: any) => {
            const file = e.target.files[0];
            if (!file) {
                return;
            }

            try {
                const fileUrl = URL.createObjectURL(file);
                const mx = this.materialXWasmService.module;
                const doc = this.materialXWasmService.getDocument;
                const genContext = this.materialXWasmService.genContext;
                const renderer = this.sceneCoreService.renderer;

                const radianceTexture = await this.materialXLightsService.initializeLighting(
                    mx,
                    doc,
                    genContext,
                    renderer,
                    fileUrl,
                );

                this.sceneCoreService.setBackground(radianceTexture);
                this.setEnvironment();

                const lights = this.materialXLightsService.getLights;
                const lightData = this.materialXLightsService.getLightData;
                const newRadianceTexture = this.materialXLightsService.getRadianceTexture;
                const irradianceTexture = this.materialXLightsService.getIrradianceTexture;

                this.updateEnvironmentUniforms(newRadianceTexture, irradianceTexture, lightData, lights);

                if (this.shaderBall) {
                    this.shaderBallUtilsService.render();
                }
                URL.revokeObjectURL(fileUrl);
            } catch (error) {
                console.error('Failed to import HDRI:', error);
            }
        };

        input.click();
    }

    setEnvironment(): void {
        const id = this.visibilityService.visible.workspace.nodeEditor.showHDRI;
        this.visibilityService.setVisibility(id, this.visibilityService.isVisible(id));
    }

    useDefaultHDRI(): void {
        try {
            const { radianceTexture, irradianceTexture, lightData, lights, loadedTexture } =
                this.materialXLightsService.restoreDefaultLighting();

            this.sceneCoreService.setBackground(loadedTexture);
            this.setEnvironment();

            this.updateEnvironmentUniforms(radianceTexture, irradianceTexture, lightData, lights);
            if (this.shaderBall) {
                this.shaderBallUtilsService.render();
            }
        } catch (error) {
            console.error('Failed to restore default HDRI:', error);
        }
    }

    setBlendMode(
        blendMode: 'opaque' | 'alpha_blend' | 'alpha_clip' | 'alpha_hashed' | 'additive' | 'multiply',
        currentMode = 'solid',
    ): void {
        const mesh = this.getCurrentMesh;

        if (!mesh) {
            return;
        }

        const material = mesh.userData['MaterialX'] as THREE.NodeMaterial;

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

        if (this.shaderBall) {
            if (this.shaderBall.material) {
                this.disposeMaterial(this.shaderBall);
            }
            this.shaderBall.material = material.clone();
            this.shaderBall.userData['MaterialX'] = material.clone();
            this.shaderBall.material.needsUpdate = true;
        }
    }
}
