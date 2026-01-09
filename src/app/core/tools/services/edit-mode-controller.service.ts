import { inject, Injectable } from '@angular/core';
import * as THREE from 'three';
import { EditModeGizmoManagerService } from './edit-mode-gizmo-manager.service';
import { SceneFacadeService } from '@services/scene/scene-facade.service';
import { CameraControlsService } from '@services/core/camera-controls.service';
import { OverlayControllerService } from '@core/domains/modeling/services/overlay/overlay-controller.service';
import { OverlayService } from '@core/domains/modeling/services/overlay/overlay.service';
import { EditOperation } from '@core/domains/modeling/types/edit-mode-operation.types';
import { ObjectSelectionService } from '@services/selection/object-selection.service';

@Injectable({ providedIn: 'root' })
export class EditModeControllerService {
  private readonly overlayControllerService = inject(OverlayControllerService);
  private readonly gizmoManagerService = inject(EditModeGizmoManagerService);
  private readonly sceneFacadeService = inject(SceneFacadeService);
  private readonly cameraControlsService = inject(CameraControlsService);
  private readonly overlayService = inject(OverlayService);
  private readonly objectSelectionService = inject(ObjectSelectionService);

  private selectedMesh: THREE.Mesh | null = null;
  private selectedIndices: number[] = [];
  private currentOperation: EditOperation | null = null;
  private lastPointerPos: THREE.Vector2 | null = null;
  private accumulatedDelta = 0;

  async startOperation(
    operation: EditOperation,
    mesh: THREE.Mesh,
    selectionIndices: number[],
  ): Promise<void> {
    if (!mesh || selectionIndices.length === 0) {
      console.warn('Cannot start operation: invalid selection');
      return;
    }

    this.selectedMesh = mesh;
    this.selectedIndices = selectionIndices.slice();
    this.currentOperation = operation;
    this.accumulatedDelta = 0;

    const currentOverlayType = this.overlayControllerService.getCurrentType();

    await this.gizmoManagerService.initializeOperation(
      operation,
      mesh,
      this.selectedIndices,
      currentOverlayType,
    );

    this.gizmoManagerService.addGizmoToScene(
      this.sceneFacadeService.sceneCore.scene,
    );

    await this.sceneFacadeService.render();
  }

  handleGizmoDragStart(screenPos: THREE.Vector2): void {
    this.lastPointerPos = screenPos.clone();
    this.accumulatedDelta = 0;
    this.cameraControlsService.controls.enabled = false;
  }

  async handleGizmoDrag(
    screenPos: THREE.Vector2,
    camera: THREE.Camera,
  ): Promise<void> {
    if (!this.gizmoManagerService.isGizmoActive || !this.lastPointerPos) {
      return;
    }

    const screenDelta = new THREE.Vector2(
      screenPos.x - this.lastPointerPos.x,
      screenPos.y - this.lastPointerPos.y,
    );

    const worldDelta = this.screenToWorldDelta(screenDelta, camera);
    this.accumulatedDelta += worldDelta;

    if (!this.selectedMesh) {
      console.warn('handleGizmoDrag: no selected mesh');
      return;
    }

    try {
      // This now triggers preview updates automatically
      await this.gizmoManagerService.updatePreview(this.accumulatedDelta);
    } catch (err) {
      console.error('Error during gizmo preview update', err);
    }

    this.lastPointerPos.copy(screenPos);
    await this.sceneFacadeService.render();
  }

  async finishOperation(): Promise<void> {
    if (this.gizmoManagerService.isGizmoActive && this.currentOperation) {
      try {
        // Commit the operation
        await this.gizmoManagerService.commitOperation();

        // After commit, sync the overlay with new geometry
        if (this.selectedMesh) {
          this.overlayService.dispose(this.selectedMesh.uuid);
          await this.overlayService.createOverlay(this.selectedMesh);
          this.overlayService.addToScene(
            this.selectedMesh.uuid,
            this.sceneFacadeService.sceneCore.scene,
          );

          // Restore persisted overlay type
          this.overlayControllerService.restorePersistedType(
            this.selectedMesh.uuid,
          );

          // Clear selection after operation
          this.objectSelectionService.clearSelection();
        }
      } catch (err) {
        console.error('Error committing operation', err);
      }
    }

    this.cleanup();
    await this.sceneFacadeService.render();
  }

  async cancelOperation(): Promise<void> {
    if (this.gizmoManagerService.isGizmoActive && this.currentOperation) {
      try {
        // Cancel reverts to original geometry
        await this.gizmoManagerService.cancelOperation();
      } catch (err) {
        console.error('Error cancelling operation', err);
      }
    }

    this.cleanup();
    await this.sceneFacadeService.render();
  }

  /**
   * Clear gizmo when switching tools or exiting edit mode
   */
  clearGizmo(): void {
    this.gizmoManagerService.clearGizmo();
    this.cleanup();
  }

  private cleanup(): void {
    this.currentOperation = null;
    this.selectedMesh = null;
    this.selectedIndices = [];
    this.lastPointerPos = null;
    this.accumulatedDelta = 0;
    this.cameraControlsService.controls.enabled = true;
  }

  private screenToWorldDelta(
    screenDelta: THREE.Vector2,
    camera: THREE.Camera,
  ): number {
    let distance = 5;
    if (this.selectedMesh) {
      const centerPos = new THREE.Vector3();
      this.selectedMesh.updateMatrixWorld(true);
      this.selectedMesh.getWorldPosition(centerPos);
      distance = camera.position.distanceTo(centerPos);
    }

    const vFOV = ((camera as THREE.PerspectiveCamera).fov * Math.PI) / 180;
    const height = 2 * Math.tan(vFOV / 2) * distance;
    const worldDeltaY = (screenDelta.y / window.innerHeight) * height;

    return -worldDeltaY;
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
}
