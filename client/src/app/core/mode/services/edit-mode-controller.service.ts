import { inject, Injectable } from '@angular/core';
import * as THREE from 'three';
import { Mode } from '@core/mode/models/mode.model';
import { SceneFacadeService } from '@services/scene/scene-facade.service';
import { CameraControlsService } from '@services/core/camera-controls.service';
import { OverlayControllerService } from '@core/domains/modeling/services/overlay/overlay-controller.service';
import { ObjectSelectionService } from '@services/selection/object-selection.service';
import { ViewportExecutionContextService } from '@core/workspace/services/viewport-context.service';
import { IModeController } from '@core/mode/types/mode-controller.types';
import { ModeControllerRegistry } from '@core/mode/services/mode-controller-registry.service';
import { ToolOperationRegistryService } from '@core/tools/services/tool-operation-registry.service';
import { ToolGizmoManagerService } from '@core/tools/services/tool-gizmo-manager.service';
import { EditOperation, OperationContext } from '@core/tools/types/operation.types';
import { ExtrudeOperationHandler } from '@core/domains/modeling/tools/extrude/extrude.handler';
import { ExtrudeGizmo } from '@core/tools/gizmos/extrude.gizmo';

@Injectable({ providedIn: 'root' })
export class EditModeControllerService implements IModeController {
    readonly modeId = Mode.EDIT;

    private readonly toolGizmoManagerService = inject(ToolGizmoManagerService);
    private readonly toolOperationRegistryService = inject(ToolOperationRegistryService);
    private readonly modeControllerRegistryService = inject(ModeControllerRegistry);
    private readonly sceneFacadeService = inject(SceneFacadeService);
    private readonly cameraControlsService = inject(CameraControlsService);
    private readonly overlayControllerService = inject(OverlayControllerService);
    private readonly objectSelectionService = inject(ObjectSelectionService);
    private readonly viewportExecutionContextService = inject(ViewportExecutionContextService);

    private scene: THREE.Scene | null = null;
    private lastPointerPos: THREE.Vector2 | null = null;
    private accumulatedDelta = 0;
    private operationContext: OperationContext | null = null;
    private activeOperationId: string | null = null;

    constructor() {
        this.registerOperations();
        this.modeControllerRegistryService.register(this);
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
        this.operationContext = null;
        this.activeOperationId = null;
        this.lastPointerPos = null;
        this.accumulatedDelta = 0;
        const controls = this.cameraControlsService.getControls(this.viewportExecutionContextService.getViewportId());
        if (controls) {
            controls.enabled = true;
        }
    }

    getGizmoObject(): THREE.Object3D | null {
        return this.toolGizmoManagerService.getObject();
    }

    isOperationActive(): boolean {
        return this.toolGizmoManagerService.isActive;
    }

    handleGizmoDragStart(pos: THREE.Vector2): void {
        this.lastPointerPos = pos.clone();
        this.accumulatedDelta = 0;
        const controls = this.cameraControlsService.getControls(this.viewportExecutionContextService.getViewportId());
        if (controls) {
            controls.enabled = false;
        }
    }

    handleGizmoDrag(pos: THREE.Vector2, camera: THREE.Camera): void {
        if (!this.toolGizmoManagerService.isActive || !this.lastPointerPos) {
            return;
        }
        const delta = new THREE.Vector2(pos.x - this.lastPointerPos.x, pos.y - this.lastPointerPos.y);
        // TODO: wasmLoaderService.queueOperationPreview(this.activeOperationId, this.accumulatedDelta)
        this.lastPointerPos.copy(pos);
        void this.sceneFacadeService.render();
    }

    async finishOperation(): Promise<void> {
        if (!this.toolGizmoManagerService.isActive || !this.operationContext) {
            return;
        }
        // TODO: wasmLoaderService.queueOperationCommit(this.activeOperationId, this.accumulatedDelta)
        this.overlayControllerService.restorePersistedType(this.operationContext.wasmHandle);
        this.objectSelectionService.clearSubElementSelection();
        this.clearGizmo();
        await this.sceneFacadeService.render();
    }

    async cancelOperation(): Promise<void> {
        // TODO: wasmLoaderService.queueOperationCancel(this.activeOperationId)
        this.clearGizmo();
        await this.sceneFacadeService.render();
    }

    async startOperation(operationId: string, wasmHandle: number): Promise<void> {
        if (!this.scene) {
            return;
        }

        const handler = this.toolOperationRegistryService.getHandler(operationId);
        if (!handler) {
            return;
        }

        const selectionType = this.overlayControllerService.currentType();

        this.operationContext = { wasmHandle, selectionType };

        if (!handler.canExecute(this.operationContext)) {
            return;
        }

        const gizmo = this.toolOperationRegistryService.createGizmo(operationId);
        if (!gizmo) {
            return;
        }

        this.activeOperationId = operationId;
        this.accumulatedDelta = 0;

        await this.toolGizmoManagerService.show(
            gizmo,
            new THREE.Vector3(0, 0, 0),
            new THREE.Vector3(0, 0, 0),
            this.scene,
        );
        await this.sceneFacadeService.render();
    }

    private registerOperations(): void {
        this.toolOperationRegistryService.register(
            EditOperation.EXTRUDE,
            new ExtrudeOperationHandler(),
            () => new ExtrudeGizmo(),
        );
    }
}
