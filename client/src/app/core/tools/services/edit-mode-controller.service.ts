import { inject, Injectable } from '@angular/core';
import * as THREE from 'three';
import { EditModeGizmoManagerService } from './edit-mode-gizmo-manager.service';
import { SceneFacadeService } from '@services/scene/scene-facade.service';
import { CameraControlsService } from '@services/core/camera-controls.service';
import { OverlayControllerService } from '@core/domains/modeling/services/overlay/overlay-controller.service';
import { EditOperation } from '@core/domains/modeling/types/edit-mode-operation.types';
import { ObjectSelectionService } from '@services/selection/object-selection.service';
import { ViewportExecutionContextService } from '@core/workspace/services/viewport-context.service';

@Injectable({ providedIn: 'root' })
export class EditModeControllerService {
    private readonly overlayControllerService = inject(OverlayControllerService);
    private readonly gizmoManagerService = inject(EditModeGizmoManagerService);
    private readonly sceneFacadeService = inject(SceneFacadeService);
    private readonly cameraControlsService = inject(CameraControlsService);
    private readonly objectSelectionService = inject(ObjectSelectionService);
    private readonly viewportExecutionContextService = inject(ViewportExecutionContextService);

    private activeWasmHandle: number | null = null;
    private selectedIndices: number[] = [];
    private currentOperation: EditOperation | null = null;
    private lastPointerPos: THREE.Vector2 | null = null;
    private accumulatedDelta = 0;

    async startOperation(operation: EditOperation, wasmHandle: number, selectionIndices: number[]): Promise<void> {
        if (selectionIndices.length === 0) {
            console.warn('Cannot start operation: empty selection');
            return;
        }

        this.activeWasmHandle = wasmHandle;
        this.selectedIndices = selectionIndices.slice();
        this.currentOperation = operation;
        this.accumulatedDelta = 0;

        const overlayType = this.overlayControllerService.currentType();

        await this.gizmoManagerService.initializeOperation(operation, wasmHandle, this.selectedIndices, overlayType);

        this.gizmoManagerService.addGizmoToScene(this.sceneFacadeService.sceneCore.scene);
        await this.sceneFacadeService.render();
    }

    handleGizmoDragStart(screenPos: THREE.Vector2): void {
        const viewportId = this.viewportExecutionContextService.getViewportId();

        this.lastPointerPos = screenPos.clone();
        this.accumulatedDelta = 0;

        const controls = this.cameraControlsService.getControls(viewportId);

        if (controls) {
            controls.enabled = false;
        }
    }

    async handleGizmoDrag(screenPos: THREE.Vector2, camera: THREE.Camera): Promise<void> {
        if (!this.gizmoManagerService.isGizmoActive || !this.lastPointerPos) {
            return;
        }

        const delta = new THREE.Vector2(screenPos.x - this.lastPointerPos.x, screenPos.y - this.lastPointerPos.y);

        this.accumulatedDelta += this.screenToWorldDelta(delta, camera);

        try {
            await this.gizmoManagerService.updatePreview(this.accumulatedDelta);
        } catch (err) {
            console.error('Error during gizmo preview update', err);
        }

        this.lastPointerPos.copy(screenPos);
        await this.sceneFacadeService.render();
    }

    async finishOperation(): Promise<void> {
        if (this.gizmoManagerService.isGizmoActive && this.currentOperation && this.activeWasmHandle !== null) {
            try {
                await this.gizmoManagerService.commitOperation();

                // WASM has rebuilt the overlay after the commit; restore the mode.
                this.overlayControllerService.restorePersistedType(this.activeWasmHandle);
                this.objectSelectionService.clearSubElementSelection();
            } catch (err) {
                console.error('Error committing operation', err);
            }
        }

        this.cleanup();
        await this.sceneFacadeService.render();
    }

    async cancelOperation(): Promise<void> {
        if (this.gizmoManagerService.isGizmoActive) {
            try {
                await this.gizmoManagerService.cancelOperation();
            } catch (err) {
                console.error('Error cancelling operation', err);
            }
        }

        this.cleanup();
        await this.sceneFacadeService.render();
    }

    clearGizmo(): void {
        this.gizmoManagerService.clearGizmo();
        this.cleanup();
    }

    getCurrentOperation(): EditOperation | null {
        return this.currentOperation;
    }

    isOperationActive(): boolean {
        return this.gizmoManagerService.isGizmoActive;
    }

    getGizmoObject(): THREE.Object3D | null {
        return this.gizmoManagerService.getGizmoObject();
    }

    private cleanup(): void {
        const viewportId = this.viewportExecutionContextService.getViewportId();

        this.currentOperation = null;
        this.activeWasmHandle = null;
        this.selectedIndices = [];
        this.lastPointerPos = null;
        this.accumulatedDelta = 0;

        const controls = this.cameraControlsService.getControls(viewportId);

        if (controls) {
            controls.enabled = true;
        }
    }

    private screenToWorldDelta(screenDelta: THREE.Vector2, camera: THREE.Camera): number {
        const distance = 5;
        const vFOV = ((camera as THREE.PerspectiveCamera).fov * Math.PI) / 180;
        const height = 2 * Math.tan(vFOV / 2) * distance;
        return -(screenDelta.y / window.innerHeight) * height;
    }
}
