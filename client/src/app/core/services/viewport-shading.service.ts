import { inject, Injectable, signal } from '@angular/core';
import * as THREE from 'three/webgpu';

import { BaseThreeService } from '@services/core/base-three.service';
import { RenderControlService } from '@services/render-control.service';
import { WasmLoaderService } from '@services/core/wasm/wasm-loader.service';
import { MaterialxRenderService } from '@core/domains/materialx/services/materialx-render.service';
import { WasmRenderingApiService } from '@services/core/wasm/api/wasm-rendering-api.service';

export type ShadingMode = 'matcap' | 'wireframe' | 'material' | 'rendered';

@Injectable({
    providedIn: 'root',
})
export class ViewportShadingService extends BaseThreeService {
    private readonly _currentMode = signal<ShadingMode>('matcap');

    readonly currentMode = this._currentMode.asReadonly();

    private readonly renderControl = inject(RenderControlService);
    private readonly materialXRenderService = inject(MaterialxRenderService);
    private readonly wasmLoaderService = inject(WasmLoaderService);
    private readonly wasmRenderingApiService = inject(WasmRenderingApiService);

    async initMatcap(): Promise<void> {
        // await this.wasmLoaderService.init();

        await this.wasmRenderingApiService.uploadMatcap('assets/matcaps/clay-default.png');
    }

    setMode(mode: ShadingMode): void {
        this._currentMode.set(mode);
        this.wasmRenderingApiService.setShadingMode(mode);
    }

    applyModeToObjects(objects: THREE.Object3D[], mode?: ShadingMode): void {
        const targetMode = mode ?? this.currentMode();

        this.renderControl.pause();

        if (targetMode === 'material' && objects.length === 0) {
            const debugMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());

            debugMesh.name = 'DebugMesh';

            debugMesh.uuid = 'debug-mesh-uuid';

            debugMesh.userData['isUserAsset'] = true;

            objects = [debugMesh];
        }

        switch (targetMode) {
            case 'matcap':
                this.wasmRenderingApiService.setShadingMode('matcap');

                this.setThreeMeshesVisible(objects, false);

                break;

            case 'wireframe':
                this.setThreeMeshesVisible(objects, true);

                objects.forEach((obj) =>
                    obj.traverse((child) => {
                        if (child instanceof THREE.Mesh) {
                            this.applyWireframeMode(child);
                        }
                    }),
                );

                break;

            case 'material':
                this.wasmRenderingApiService.setShadingMode('material');

                this.setThreeMeshesVisible(objects, true);

                objects.forEach((obj) =>
                    obj.traverse((child) => {
                        if (child instanceof THREE.Mesh) {
                            this.applyMaterialMode(child, obj.name);
                        }
                    }),
                );

                break;

            case 'rendered':
                this.wasmRenderingApiService.setShadingMode('matcap');

                this.setThreeMeshesVisible(objects, false);

                break;
        }

        this.renderControl.resume();
    }

    private setThreeMeshesVisible(objects: THREE.Object3D[], visible: boolean): void {
        objects.forEach((obj) =>
            obj.traverse((child) => {
                if (child instanceof THREE.Mesh && child.userData['isUserAsset']) {
                    child.visible = visible;
                }
            }),
        );
    }

    private applyWireframeMode(mesh: THREE.Mesh): void {
        if (!mesh.userData['isUserAsset']) {
            return;
        }

        mesh.material = new THREE.MeshBasicMaterial({
            color: 0xffffff,
            wireframe: true,
        });
    }

    private applyMaterialMode(mesh: THREE.Mesh, groupName: string): void {
        const existingMaterial = mesh.userData['MaterialX'];

        if (existingMaterial) {
            mesh.material = (existingMaterial as THREE.NodeMaterial).clone();

            mesh.material.needsUpdate = true;
            return;
        }

        this.materialXRenderService.buildMaterialForMesh(mesh, groupName);
    }

    override ngOnDestroy(): void {
        super.ngOnDestroy();
    }
}
