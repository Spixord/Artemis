import { inject, Injectable } from '@angular/core';
import * as THREE from 'three/webgpu';
import { BehaviorSubject } from 'rxjs';
import { BaseThreeService } from '@services/core/base-three.service';
import { RenderControlService } from '@services/render-control.service';
import { MaterialXShaderService } from '@core/domains/materialx/services/materialx-shader.service';
import { WasmLoaderService } from '@services/core/wasm-loader.service';

export type ShadingMode = 'solid' | 'wireframe' | 'material' | 'rendered';

@Injectable({
    providedIn: 'root',
})
export class ViewportShadingService extends BaseThreeService {
    private currentModeSubject = new BehaviorSubject<ShadingMode>('solid');
    currentMode$ = this.currentModeSubject.asObservable();

    private readonly renderControl = inject(RenderControlService);
    private readonly materialXShaderService = inject(MaterialXShaderService);
    private readonly wasmLoaderService = inject(WasmLoaderService);

    get currentMode(): ShadingMode {
        return this.currentModeSubject.value;
    }

    async initMatcap(): Promise<void> {
        await this.wasmLoaderService.init();
        await this.wasmLoaderService.uploadMatcap('assets/matcaps/clay-default.png');
    }

    setMode(mode: ShadingMode): void {
        this.currentModeSubject.next(mode);
    }

    applyModeToObjects(objects: THREE.Object3D[], mode?: ShadingMode): void {
        const targetMode = mode ?? this.currentMode;
        this.renderControl.pause();

        if (targetMode === 'material' && objects.length === 0) {
            const debugMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());

            debugMesh.name = 'DebugMesh';
            debugMesh.uuid = 'debug-mesh-uuid';
            debugMesh.userData['isUserAsset'] = true;

            objects = [debugMesh];
        }

        switch (targetMode) {
            case 'solid':
                this.wasmLoaderService.setShadingMode('matcap');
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
                this.wasmLoaderService.setShadingMode('matcap');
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
        mesh.material = new THREE.MeshBasicMaterial({ color: 0xffffff, wireframe: true });
    }

    private applyMaterialMode(mesh: THREE.Mesh, groupName: string): void {
        // if (!mesh.userData['isUserAsset']) {
        //     return;
        // }
        if (mesh.userData['MaterialX']) {
            mesh.material = (mesh.userData['MaterialX'] as THREE.NodeMaterial).clone();
            mesh.material.needsUpdate = true;
            return;
        }
        this.materialXShaderService.buildMaterialForMesh(mesh, groupName);
    }

    override ngOnDestroy(): void {
        super.ngOnDestroy();
    }
}
