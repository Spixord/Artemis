import { inject, Injectable } from '@angular/core';
import * as THREE from 'three';
import { Mode } from '@core/mode/models/mode.model';
import { IModeController } from '@core/mode/types/mode-controller.types';
import { ModeControllerRegistry } from '@core/mode/services/mode-controller-registry.service';
import { ToolGizmoManagerService } from '@core/tools/services/tool-gizmo-manager.service';
import { EditModeOperationsBootstrap } from '@core/mode/services/edit-mode-bootstrap';

@Injectable({ providedIn: 'root' })
export class EditModeControllerService implements IModeController {
    readonly modeId = Mode.EDIT;

    private readonly toolGizmoManagerService = inject(ToolGizmoManagerService);
    private readonly modeControllerRegistryService = inject(ModeControllerRegistry);

    private scene: THREE.Scene | null = null;

    constructor() {
        inject(EditModeOperationsBootstrap);
        this.modeControllerRegistryService.register(this);
    }

    activate(scene: THREE.Scene, _camera: THREE.Camera): void {
        this.scene = scene;
    }

    deactivate(): void {
        this.clearGizmo();
        this.scene = null;
    }

    /** Called from the animation loop to keep billboarded gizmos facing the camera. */
    updateGizmoFacing(camera: THREE.Camera): void {
        this.toolGizmoManagerService.updateFacing(camera);
    }

    /** Tears down any active gizmo – call on mode exit or tool switch. */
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
}
