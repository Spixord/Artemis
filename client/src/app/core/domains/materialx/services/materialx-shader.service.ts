import { inject, Injectable } from '@angular/core';
import * as THREE from 'three/webgpu';

import { MaterialXLightsService } from '@core/domains/materialx/services/materialx-lights.service';
import { MaterialXUniformService } from '@core/domains/materialx/services/materialx-uniforms.service';
import { ShaderBallUtilsService } from '@core/domains/materialx/services/shader-ball-utils.service';
import { VisibilityService } from '@services/visibility-service';
import { MaterialxRenderService } from '@core/domains/materialx/services/materialx-render.service';
import { MX_TASK, MxGenerateResult } from '@workers/materialx/materialx-worker.types';
import { MaterialXWorkerClient } from '@core/domains/materialx/services/materialx-worker-client.service';
import { SceneCoreService } from '@services/scene/scene-core.service';
import { JobContext } from '@jobs/job.types';

@Injectable()
export class MaterialXShaderService {
    private readonly client = inject(MaterialXWorkerClient);
    private readonly materialXUniformService = inject(MaterialXUniformService);
    private readonly materialXLightsService = inject(MaterialXLightsService);
    private readonly shaderBallUtilsService = inject(ShaderBallUtilsService);
    private readonly materialXRenderService = inject(MaterialxRenderService);
    private readonly visibilityService = inject(VisibilityService);
    private readonly sceneCoreService = inject(SceneCoreService);

    private shaderBallMesh!: THREE.Mesh;

    get currentMaterial$() {
        return this.materialXUniformService.currentMeshSubject.asObservable();
    }

    setCurrentMesh(mesh: THREE.Mesh): void {
        this.materialXUniformService.currentMeshSubject.next(mesh);
    }

    get getCurrentMesh(): THREE.Mesh | null {
        return this.materialXUniformService.currentMeshSubject.value;
    }

    get shaderBall(): THREE.Mesh {
        return this.shaderBallMesh;
    }

    setShaderBall(mesh: THREE.Mesh): void {
        this.shaderBallMesh = mesh;
    }

    get materialXCache(): Map<string, THREE.NodeMaterial> {
        return this.materialXRenderService.materialXCache;
    }

    setAssignMaterial(
        assignName: string,
        geomName: string,
        materialName = 'M_Default',
        lookName = 'L_Default',
    ): Promise<void> {
        return this.materialXRenderService.setAssignMaterial(assignName, geomName, materialName, lookName);
    }

    removeMaterialAssign(assignName: string, lookName = 'L_Default'): Promise<void> {
        return this.materialXRenderService.removeMaterialAssign(assignName, lookName);
    }

    makeAssignName(name: string, uuid: string): string {
        return this.materialXRenderService.makeAssignName(name, uuid);
    }

    makeGeomName(groupName: string, childName: string, uuid: string): string {
        return this.materialXRenderService.makeGeomName(groupName, childName, uuid);
    }

    updateShaderForGeometry(obj: THREE.Mesh, currentMode = 'solid', lookName = 'L_Default'): Promise<void> {
        return this.materialXRenderService.updateShaderForGeometry(obj, currentMode, lookName);
    }

    buildMaterialForMesh(
        child: THREE.Mesh,
        groupName: string,
        lookName = 'L_Default',
        currentMode = 'material',
    ): Promise<void> {
        return this.materialXRenderService.buildMaterialForMesh(child, groupName, lookName, currentMode);
    }

    disposeMaterial(child: THREE.Mesh): void {
        this.materialXRenderService.disposeMaterial(child);
    }

    setBlendMode(
        blendMode: 'opaque' | 'alpha_blend' | 'alpha_clip' | 'alpha_hashed' | 'additive' | 'multiply',
        currentMode = 'solid',
    ): void {
        const mesh = this.getCurrentMesh;

        if (!mesh) {
            return;
        }

        this.materialXRenderService.setBlendMode(mesh, blendMode, currentMode);

        if (this.shaderBall) {
            const material = mesh.userData['MaterialX'] as THREE.NodeMaterial | undefined;

            if (material) {
                if (this.shaderBall.material) {
                    this.materialXRenderService.disposeMaterial(this.shaderBall);
                }

                this.shaderBall.material = material.clone();

                this.shaderBall.userData['MaterialX'] = this.shaderBall.material;

                this.shaderBall.material.needsUpdate = true;
            }

            this.shaderBallUtilsService.render();
        }
    }

    async initialize(context: JobContext = {}): Promise<void> {
        const radiance = await this.materialXLightsService.initializeLighting(
            this.materialXRenderService.getRenderer(),
        );
        this.sceneCoreService.scene.userData['isRealBg'] = false;
        this.sceneCoreService.setBackground(radiance);

        const res = await this.client.run<unknown, MxGenerateResult>(
            MX_TASK.GENERATE,
            { target: { kind: 'node', name: 'surface' }, lookName: 'L_Default', cachedMaterials: [] },
            { label: 'Default material', context, uiMode: 'BLOCK_TAB' },
        );
        if (res.status === 'ok') {
            this.materialXRenderService.materialXCache.set(
                'M_Default',
                this.materialXRenderService.buildNodeMaterial(res),
            );
        }
    }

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

            for (const key of ['u_envRadiance', 'u_envIrradiance']) {
                const node = args[key];

                if (node?.value instanceof THREE.Texture) {
                    node.value = key === 'u_envIrradiance' ? irradianceTexture : radianceTexture;
                }
            }

            material.needsUpdate = true;
        };

        this.materialXRenderService.materialXCache.forEach(updateMaterialUniforms);

        const shaderBall = this.shaderBall;

        if (shaderBall) {
            if (shaderBall.material instanceof THREE.NodeMaterial) {
                updateMaterialUniforms(shaderBall.material);
            }

            if (shaderBall.userData['MaterialX'] instanceof THREE.NodeMaterial) {
                updateMaterialUniforms(shaderBall.userData['MaterialX']);
            }
        }
    }

    async importHDRI(): Promise<void> {
        const input = document.createElement('input');

        input.type = 'file';
        input.accept = '.hdr';

        input.onchange = async (event: Event) => {
            const target = event.target as HTMLInputElement | null;

            const file = target?.files?.[0];

            if (!file) {
                return;
            }

            try {
                const fileUrl = URL.createObjectURL(file);

                const renderer = this.materialXRenderService.getRenderer();

                if (!renderer) {
                    throw new Error('MaterialX rendering runtime is not ready');
                }

                const radianceTexture = await this.materialXLightsService.initializeLighting(renderer, fileUrl);

                this.setEnvironment();

                this.updateEnvironmentUniforms(
                    radianceTexture,
                    this.materialXLightsService.getIrradianceTexture,
                    this.materialXLightsService.getLightData,
                    this.materialXLightsService.getLights,
                );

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
        const { radianceTexture, irradianceTexture, lightData, lights, loadedTexture } =
            this.materialXLightsService.restoreDefaultLighting();

        void loadedTexture;

        if (this.shaderBall) {
            this.shaderBallUtilsService.render();
        }

        this.updateEnvironmentUniforms(radianceTexture, irradianceTexture, lightData, lights);
    }

    clearCaches(): void {
        this.materialXRenderService.clearCaches();
    }
}
