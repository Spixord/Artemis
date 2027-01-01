import { inject, Injectable } from '@angular/core';
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';

import { MaterialXLightsService } from '@core/domains/materialx/services/materialx-lights.service';
import { MaterialXUniformService } from '@core/domains/materialx/services/materialx-uniforms.service';
import { ObjectSelectionService } from '@services/selection/object-selection.service';
import { SceneCoreService } from '@services/scene/scene-core.service';
import { createMxWgslMaterial } from '@core/domains/materialx/services/mxtsladapter';
import { WasmMaterialsApiService } from '@services/core/wasm/api/wasm-materials-api.service';
import { MX_TASK, MxGenerateResult, MxShaderPayload } from '@workers/materialx/materialx-worker.types';
import { StaleJobResultError } from '@jobs/job-errors';
import { MaterialXWorkerClient } from '@core/domains/materialx/services/materialx-worker-client.service';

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
    private readonly client = inject(MaterialXWorkerClient);
    private readonly materialXLightsService = inject(MaterialXLightsService);
    private readonly materialXUniformService = inject(MaterialXUniformService);
    private readonly sceneCoreService = inject(SceneCoreService);
    private readonly objectSelectionService = inject(ObjectSelectionService);
    private readonly wasmMaterialsApiService = inject(WasmMaterialsApiService);

    private readonly materialCache = new Map<string, THREE.NodeMaterial>();
    private readonly generation = new Map<string, number>();

    get materialXCache(): Map<string, THREE.NodeMaterial> {
        return this.materialCache;
    }

    getRenderer(): THREE.WebGPURenderer {
        return this.sceneCoreService.renderer;
    }

    buildNodeMaterial(res: MxShaderPayload): THREE.NodeMaterial {
        const manifest = res.manifest as WgslManifest;
        const wgsl = res.wgsl;

        try {
            this.uploadGeneratedMaterial(wgsl, manifest);
        } catch (error) {
            console.error('[MaterialXRender] Failed to upload generated material to Rust:', error);
        }

        this.materialXUniformService.setUniformNames(res.uniformPaths);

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

        const materialTextures = this.materialXUniformService.loadMaterialTextures(res.textures, textureLoader);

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

        material.transparent = res.isTransparent;
        material.name = res.materialName;
        material.side = THREE.DoubleSide;
        material.userData['__viewport'] = true;

        return material;
    }

    async buildMaterialForMesh(
        child: THREE.Mesh,
        groupName: string,
        lookName = 'L_Default',
        currentMode = 'material',
    ): Promise<void> {
        const res = await this.client.run<unknown, MxGenerateResult>(
            MX_TASK.GENERATE,
            {
                target: {
                    kind: 'assign',
                    assignName: this.makeAssignName(child.name, child.uuid),
                    groupName,
                    ensureDefault: true,
                },
                lookName,
                cachedMaterials: [...this.materialCache.keys()],
            },
            { label: 'Generating shader' },
        );

        if (res.status === 'cached') {
            this.loadMaterial(this.materialCache.get(res.materialName)!, child, currentMode);
            return;
        }
        if (res.status === 'skipped') {
            if (res.message) {
                console.error(res.message);
            }
            return;
        }

        this.loadMaterial(this.buildNodeMaterial(res), child, currentMode);
        this.materialCache.set(res.materialName, child.userData['MaterialX']);
    }

    async updateShaderForGeometry(obj: THREE.Mesh, currentMode = 'solid', lookName = 'L_Default'): Promise<void> {
        if (!obj) {
            return;
        }
        const token = (this.generation.get(obj.uuid) ?? 0) + 1;
        this.generation.set(obj.uuid, token);
        try {
            const res = await this.client.run<unknown, MxGenerateResult>(
                MX_TASK.GENERATE,
                {
                    target: {
                        kind: 'assign',
                        assignName: this.makeAssignName(obj.name, obj.uuid),
                        groupName: this.objectSelectionService.selectedGroupName,
                    },
                    lookName,
                    cachedMaterials: this.materialCache.has('M_Default') ? ['M_Default'] : [],
                },
                { label: 'Generating shader', canCommit: () => this.generation.get(obj.uuid) === token },
            );

            if (res.status === 'cached') {
                this.loadMaterial(this.materialCache.get(res.materialName)!, obj, currentMode);
                return;
            }
            if (res.status !== 'ok') {
                return;
            }
            const nodeMaterial = this.buildNodeMaterial(res);
            nodeMaterial.userData['__viewport'] = true;

            this.loadMaterial(nodeMaterial, obj, currentMode);
            this.materialCache.set(res.materialName, obj.userData['MaterialX']);
            void this.sceneCoreService.render();
        } catch (e) {
            if (!(e instanceof StaleJobResultError)) {
                console.error('[MaterialXRender] shader update failed', e);
            }
        }
    }

    setAssignMaterial(
        assignName: string,
        geomName: string,
        materialName = 'M_Default',
        lookName = 'L_Default',
    ): Promise<void> {
        return this.client.run(
            MX_TASK.ASSIGN,
            { op: 'set', assignName, geomName, materialName, lookName },
            { label: 'Assign material' },
        );
    }

    removeMaterialAssign(assignName: string, lookName = 'L_Default'): Promise<void> {
        return this.client.run(MX_TASK.ASSIGN, { op: 'remove', assignName, lookName }, { label: 'Remove assignment' });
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
