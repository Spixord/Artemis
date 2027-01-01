import { inject, Injectable, OnDestroy } from '@angular/core';
import * as THREE from 'three';
import { Mode } from '@core/mode/models/mode.model';
import { IModeController } from '@core/mode/types/mode-controller.types';
import { ModeControllerRegistry } from '@core/mode/services/mode-controller-registry.service';
import { ToolGizmoManagerService } from '@core/tools/services/tool-gizmo-manager.service';
import { ViewportIdService } from '@core/workspace/services/viewport-id.service';

@Injectable()
export class EditModeControllerService implements IModeController, OnDestroy {
    readonly modeId = Mode.EDIT;

    private readonly toolGizmoManagerService = inject(ToolGizmoManagerService);

    private readonly modeControllerRegistry = inject(ModeControllerRegistry);

    private viewportId: number = ViewportIdService.NONE;
    private scene: THREE.Scene | null = null;

    setViewportId(viewportId: number): void {
        this.viewportId = viewportId;

        this.modeControllerRegistry.register(viewportId, this);
    }

    activate(scene: THREE.Scene, _camera: THREE.Camera): void {
        this.scene = scene;
    }

    deactivate(): void {
        this.clearGizmo();
        this.scene = null;
    }

    updateGizmoFacing(camera: THREE.Camera): void {
        this.toolGizmoManagerService.updateFacing(camera);
    }

    clearGizmo(): void {
        this.toolGizmoManagerService.clear();
    }

    getGizmoObject(): THREE.Object3D | null {
        return this.toolGizmoManagerService.getObject();
    }

    isOperationActive(): boolean {
        return this.toolGizmoManagerService.isActive;
    }

    getScene(): THREE.Scene | null {
        return this.scene;
    }

    ngOnDestroy(): void {
        if (this.viewportId !== ViewportIdService.NONE) {
            this.modeControllerRegistry.unregister(this.viewportId, this.modeId);
        }
    }
}
