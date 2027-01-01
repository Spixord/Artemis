import { inject, Injectable } from '@angular/core';
import * as THREE from 'three';
import { SceneCoreService } from '@services/scene/scene-core.service';
import { ViewportIdService } from '@core/workspace/services/viewport-id.service';
import { WasmViewportApiService } from '@services/core/wasm/api/wasm-viewport-api.service';

@Injectable({
    providedIn: 'root',
})
export class SceneHelpersService {
    private readonly sceneCoreService = inject(SceneCoreService);
    private readonly wasmViewportApiService = inject(WasmViewportApiService);

    private viewportId: number = ViewportIdService.NONE;

    toggleGrid(viewportId: number): void {
        this.viewportId = viewportId;
        this.wasmViewportApiService.setGridVisible(this.viewportId, !this.gridVisible);
    }

    get gridVisible(): boolean {
        return this.wasmViewportApiService.getGridVisible(this.viewportId);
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
