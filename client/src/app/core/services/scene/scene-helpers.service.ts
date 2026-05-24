import { inject, Injectable } from '@angular/core';
import * as THREE from 'three';
import { SceneCoreService } from '@services/scene/scene-core.service';
import { WasmLoaderService } from '@services/core/wasm-loader.service';
import { ViewportIdService } from '@core/workspace/services/viewport-id.service';

@Injectable({
    providedIn: 'root',
})
export class SceneHelpersService {
    private readonly sceneCoreService = inject(SceneCoreService);
    private readonly wasmLoaderService = inject(WasmLoaderService);

    private viewportId: number = ViewportIdService.NONE;

    toggleGrid(viewportId: number): void {
        this.viewportId = viewportId;
        this.wasmLoaderService.setGridVisible(this.viewportId, !this.gridVisible);
    }

    get gridVisible(): boolean {
        return this.wasmLoaderService.getGridVisible(this.viewportId);
    }

    async updateGrid(): Promise<void> {
        this.sceneCoreService.render();
    }

    updateGridForNewModel(model: THREE.Object3D): void {
        const boundingBox = new THREE.Box3().setFromObject(model);
        const size = boundingBox.getSize(new THREE.Vector3());
        const maxDim = Math.max(size.x, size.y, size.z);
    }
}
