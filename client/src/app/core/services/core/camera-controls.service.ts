import { EventEmitter, inject, Injectable } from '@angular/core';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { SceneCoreService } from '@services/scene/scene-core.service';
import { BaseThreeService } from '@services/core/base-three.service';

@Injectable({ providedIn: 'root' })
export class CameraControlsService extends BaseThreeService {
    private readonly controlsMap = new Map<number, OrbitControls>();
    cameraChanged = new EventEmitter<void>();
    private sceneCoreService = inject(SceneCoreService);

    get controls(): OrbitControls {
        return this.controlsMap.values().next().value as OrbitControls;
    }

    getControlsForViewport(viewportId: number): OrbitControls | undefined {
        return this.controlsMap.get(viewportId);
    }

    initControls(viewportId: number, domElement: HTMLElement): void {
        if (this.controlsMap.has(viewportId)) {
            return;
        }

        const controls = new OrbitControls(this.sceneCoreService.camera, domElement);
        controls.enableDamping = false;
        controls.maxPolarAngle = Math.PI;
        controls.addEventListener('change', () => this.cameraChanged.emit());

        this.controlsMap.set(viewportId, controls);
    }

    disposeViewport(viewportId: number): void {
        const controls = this.controlsMap.get(viewportId);
        if (controls) {
            controls.dispose();
            this.controlsMap.delete(viewportId);
        }
    }

    dispose(): void {
        this.controlsMap.forEach((c) => c.dispose());
        this.controlsMap.clear();
        this.cameraChanged.complete();
    }

    override ngOnDestroy(): void {
        this.dispose();
        super.ngOnDestroy();
    }
}
