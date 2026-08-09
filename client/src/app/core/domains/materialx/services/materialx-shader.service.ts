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
import { buildWgslManifest } from '@core/domains/materialx/services/wgslmanifest';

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
        const manifest = buildWgslManifest(shader, wgsl);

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
