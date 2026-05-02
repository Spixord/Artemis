import {
    AfterViewInit,
    ChangeDetectionStrategy,
    Component,
    ElementRef,
    inject,
    OnDestroy,
    OnInit,
    viewChild,
} from '@angular/core';
import { Subscription } from 'rxjs';
import * as THREE from 'three';

import { SceneFacadeService } from '@services/scene/scene-facade.service';
import { ModeManagerService } from '@core/mode/services/mode-manager.service';
import { Mode } from '@core/mode/models/mode.model';
import { WasmLoaderService } from '@services/core/wasm-loader.service';
import { ObjectSelectionService } from '@services/selection/object-selection.service';
import { SelectionResult } from '@core/domains/modeling/types/overlay.types';
import { EditModeControllerService } from '@core/tools/services/edit-mode-controller.service';
import { OverlayService } from '@core/domains/modeling/services/overlay/overlay.service';
import { OverlayControllerService } from '@core/domains/modeling/services/overlay/overlay-controller.service';
import { ContextMenuDirective } from '@directives/context-menu.directive';
import { RendererService } from '@services/core/renderer.service';
import { NodeDrillDownService } from '@core/domains/node-graph/services/node-drilldown.service';
import { DomainRegistryService } from '@core/domains/node-graph/services/domain-registry.service';
import { GraphNodeSelectionService } from '@core/domains/node-graph/services/graph-node-selection.service';
import { TapeExecutorService } from '@core/domains/node-graph/services/tape-executor.service';
import { ModelingGraphBootstrapService } from '@core/domains/modeling/services/modeling-graph-bootstrap.service';
import { GraphCoreService } from '@core/domains/node-graph/services/graph-core.service';
import { NONE } from '@core/domains/node-graph/types/node-graph.types';

@Component({
    changeDetection: ChangeDetectionStrategy.OnPush,
    selector: 'app-three-canvas',
    templateUrl: './three-canvas.component.html',
    imports: [ContextMenuDirective],
})
export class ThreeCanvasComponent implements OnInit, AfterViewInit, OnDestroy {
    readonly canvasContainer = viewChild<ElementRef<HTMLDivElement>>('canvasContainer');

    private layoutSub: Subscription | null = null;

    private subs: Subscription[] = [];
    private readonly sceneFacadeService = inject(SceneFacadeService);
    private readonly rendererService = inject(RendererService);
    private readonly modeManagerService = inject(ModeManagerService);
    private readonly wasmLoaderService = inject(WasmLoaderService);
    private readonly objectSelectionService = inject(ObjectSelectionService);
    private readonly overlayService = inject(OverlayService);
    private readonly editModeControllerService = inject(EditModeControllerService);
    private readonly overlayControllerService = inject(OverlayControllerService);
    private readonly nodeDrillDownService = inject(NodeDrillDownService);
    private readonly domainRegistryService = inject(DomainRegistryService);
    private readonly tapeExecutorService = inject(TapeExecutorService);
    private readonly modelingGraphBootstrapService = inject(ModelingGraphBootstrapService);
    private readonly graphNodeSelectionService = inject(GraphNodeSelectionService);
    private readonly graphCoreService = inject(GraphCoreService);

    // Pointer/drag tracking
    private pointerDownPos: { x: number; y: number } | null = null;
    private pointerDownId: number | null = null;
    private isDragging = false;
    private readonly dragThresholdPx = 5;

    // Gizmo dragging state
    private isDraggingGizmo = false;
    private gizmoRaycaster = new THREE.Raycaster();

    private isSceneReady = false;

    // Bound handlers
    private pointerMoveHandler = this.onPointerMove.bind(this);
    private pointerUpHandler = this.onPointerUp.bind(this);
    private pointerDownHandler = this.onPointerDown.bind(this);

    ngOnInit(): void {
        this.subs.push(
            this.sceneFacadeService.sceneReady$.subscribe((ready) => {
                this.isSceneReady = ready;
            }),
        );

        this.subs.push(
            this.modeManagerService.mode$.subscribe((mode) => {
                this.handleModeChange(mode);
            }),
        );

        this.modeManagerService.setModeValidator((targetMode: Mode) => {
            if (targetMode === Mode.EDIT) {
                return this.objectSelectionService.getSelectedObject() !== undefined;
            }
            return true;
        });
    }

    async ngAfterViewInit(): Promise<void> {
        await this.sceneFacadeService.initializeAll(this.canvasContainer()!.nativeElement);

        this.rendererService.startLoop(this.sceneFacadeService.camera);

        this.attachPointerHandlers();

        if (this.isDevelopmentEnvironment()) {
            this.setupDevelopmentGlobals();
        }

        await this.animate();
    }

    disposeGizmo(): void {
        this.layoutSub?.unsubscribe();
        this.layoutSub = null;
    }

    triggerResize(): void {
        const rect = this.canvasContainer()!.nativeElement.getBoundingClientRect();
        const width = Math.max(0, Math.floor(rect.width));
        const height = Math.max(0, Math.floor(rect.height));

        this.sceneFacadeService.sceneCore.camera.aspect = width / Math.max(1, height);
        this.sceneFacadeService.sceneCore.camera.updateProjectionMatrix();
        this.rendererService.updateResolution?.(width, height);
        this.sceneFacadeService.render().catch(() => {
            /* empty */
        });
    }

    ngOnDestroy(): void {
        this.subs.forEach((s) => s.unsubscribe());
        this.detachPointerHandlers();
        this.overlayService.disposeAll();
        this.disposeGizmo();
        this.sceneFacadeService.sceneCore.dispose();
    }

    private attachPointerHandlers(): void {
        const canvas = this.sceneFacadeService.sceneCore?.renderer?.domElement;
        if (!canvas) {
            return;
        }
        canvas.addEventListener('pointerdown', this.pointerDownHandler, {
            passive: false,
        });
        canvas.addEventListener('pointermove', this.pointerMoveHandler, {
            passive: true,
        });
        canvas.addEventListener('pointerup', this.pointerUpHandler, {
            passive: true,
        });
        canvas.addEventListener('pointercancel', this.pointerUpHandler, {
            passive: true,
        });
    }

    private detachPointerHandlers(): void {
        const canvas = this.sceneFacadeService.sceneCore?.renderer?.domElement;
        if (!canvas) {
            return;
        }
        canvas.removeEventListener('pointerdown', this.pointerDownHandler);
        canvas.removeEventListener('pointermove', this.pointerMoveHandler);
        canvas.removeEventListener('pointerup', this.pointerUpHandler);
        canvas.removeEventListener('pointercancel', this.pointerUpHandler);
    }

    private onPointerDown(event: PointerEvent): void {
        const canvas = this.sceneFacadeService.sceneCore.renderer.domElement;
        const rect = canvas.getBoundingClientRect();

        this.pointerDownPos = {
            x: event.clientX - rect.left,
            y: event.clientY - rect.top,
        };
        this.pointerDownId = event.pointerId;
        this.isDragging = false;

        if (this.modeManagerService.isMode(Mode.EDIT)) {
            const ndc = this.getNormalizedDeviceCoordinates(
                event.clientX - rect.left,
                event.clientY - rect.top,
                canvas,
            );

            const gizmoObject = this.editModeControllerService.getGizmoObject();
            if (gizmoObject) {
                this.gizmoRaycaster.setFromCamera(ndc, this.sceneFacadeService.sceneCore.camera);
                const intersections = this.gizmoRaycaster.intersectObject(gizmoObject, true);

                if (intersections.length > 0) {
                    event.preventDefault();
                    event.stopPropagation();
                    this.isDraggingGizmo = true;

                    const screenPos = new THREE.Vector2(event.clientX - rect.left, event.clientY - rect.top);
                    this.editModeControllerService.handleGizmoDragStart(screenPos);

                    try {
                        (event.target as Element)?.setPointerCapture?.(event.pointerId);
                    } catch (e) {
                        /* empty */
                    }
                    return;
                }
            }
        }

        try {
            (event.target as Element)?.setPointerCapture?.(event.pointerId);
        } catch (e) {
            /* empty */
        }
    }

    private onPointerMove(event: PointerEvent): void {
        if (this.pointerDownPos === null || this.pointerDownId !== event.pointerId) {
            return;
        }

        const canvas = this.sceneFacadeService.sceneCore.renderer.domElement;
        const rect = canvas.getBoundingClientRect();
        const dx = event.clientX - rect.left - this.pointerDownPos.x;
        const dy = event.clientY - rect.top - this.pointerDownPos.y;
        const distSq = dx * dx + dy * dy;

        if (distSq > this.dragThresholdPx * this.dragThresholdPx) {
            this.isDragging = true;
        }

        if (this.isDraggingGizmo && this.editModeControllerService.isOperationActive()) {
            const screenPos = new THREE.Vector2(event.clientX - rect.left, event.clientY - rect.top);
            this.editModeControllerService.handleGizmoDrag(screenPos, this.sceneFacadeService.sceneCore.camera);
        }
    }

    private onPointerUp(event: PointerEvent): void {
        if (this.pointerDownId !== event.pointerId) {
            this.resetPointerState();
            return;
        }

        const canvas = this.rendererService.getCanvas();
        const rect = canvas.getBoundingClientRect();

        if (this.isDraggingGizmo) {
            this.editModeControllerService.finishOperation();
            this.isDraggingGizmo = false;
        } else if (!this.isDragging && this.modeManagerService.isMode(Mode.EDIT)) {
            const pixelX = Math.max(
                0,
                Math.min(canvas.width - 1, Math.floor(((event.clientX - rect.left) * canvas.width) / rect.width)),
            );
            const pixelY = Math.max(
                0,
                Math.min(canvas.height - 1, Math.floor(((event.clientY - rect.top) * canvas.height) / rect.height)),
            );

            this.overlayControllerService
                .pickElement(pixelX, pixelY, event.shiftKey)
                .then((result) => {
                    if (result) {
                        this.handlePickResult(result);
                    }
                })
                .catch((err) => console.error('pick error', err));
        }

        try {
            (event.target as Element)?.releasePointerCapture?.(event.pointerId);
        } catch (e) {
            /* empty */
        }

        this.resetPointerState();
    }

    private resetPointerState(): void {
        this.pointerDownPos = null;
        this.pointerDownId = null;
        this.isDragging = false;
        this.isDraggingGizmo = false;
    }

    private getNormalizedDeviceCoordinates(screenX: number, screenY: number, canvas: HTMLCanvasElement): THREE.Vector2 {
        const rect = canvas.getBoundingClientRect();
        return new THREE.Vector2(
            ((screenX - rect.left) / rect.width) * 2 - 1,
            -((screenY - rect.top) / rect.height) * 2 + 1,
        );
    }

    private handlePickResult(result: SelectionResult): void {
        const objectHandle = this.objectSelectionService.getSelectedObject();
        if (objectHandle === undefined) {
            return;
        }

        const currentSelection = this.overlayService.getSelection(objectHandle);

        this.graphNodeSelectionService
            .applyPickResult(objectHandle, result, currentSelection)
            .then((success) => {
                if (!success) {
                    console.warn('[ThreeCanvas] tape failed — selection not committed');
                    this.overlayControllerService.clearSelection();
                }
            })
            .catch((err) => console.error('[ThreeCanvas] applyPickResult error', err));
    }

    private handleModeChange(mode: Mode): void {
        if (mode === Mode.EDIT) {
            this.enterEditMode();
        } else {
            this.exitEditMode();
        }
    }

    private async enterEditMode(): Promise<void> {
        this.objectSelectionService.setSelectionLocked(true);
        this.sceneFacadeService.outlineEffect.setSelectedHandle(NONE);

        const objectHandle = this.objectSelectionService.getSelectedObject();
        const nodeId = this.objectSelectionService.getSelectedNodeId();

        if (nodeId !== NONE) {
            this.nodeDrillDownService.push({
                label: 'Object',
                domain: 'Geometry',
                nodeId,
            });

            await this.modelingGraphBootstrapService.openObjectModelGraph(
                nodeId,
                this.graphCoreService.currentObjectUuid!,
            );

            await this.tapeExecutorService.execute('topology');
        }

        if (objectHandle !== NONE) {
            await this.showTopologyOverlay(objectHandle);
            this.overlayControllerService.restorePersistedType(Number(objectHandle));
        }
    }

    private exitEditMode(): void {
        if (!this.isSceneReady) {
            return;
        }

        this.objectSelectionService.setSelectionLocked(false);

        if (this.nodeDrillDownService.isNested()) {
            this.nodeDrillDownService.pop();
            this.domainRegistryService.switchDomain('Geometry');
        }

        const selectedObjectHandle = this.objectSelectionService.getSelectedObject();
        if (selectedObjectHandle === NONE) {
            return;
        }

        this.sceneFacadeService.outlineEffect.setSelectedHandle(selectedObjectHandle);
        this.editModeControllerService.clearGizmo();
    }

    private async showTopologyOverlay(objectHandle: number): Promise<void> {
        this.overlayControllerService.restorePersistedType(objectHandle);
        requestAnimationFrame(() => {
            this.sceneFacadeService.render();
        });
    }

    private async animate(): Promise<void> {
        requestAnimationFrame(() => this.animate());

        if (this.editModeControllerService.isOperationActive()) {
            const gizmoManager = (this.editModeControllerService as any).gizmoManagerService;
            if (gizmoManager) {
                gizmoManager.updateGizmoFacing(this.sceneFacadeService.sceneCore.camera);
            }
        }

        await this.sceneFacadeService.render();
    }

    private isDevelopmentEnvironment(): boolean {
        return (
            typeof window !== 'undefined' &&
            (typeof (window as any).playwright !== 'undefined' ||
                typeof (window as any).playwrightVersion !== 'undefined' ||
                (location.hostname === 'localhost' && location.port === '4200'))
        );
    }

    private setupDevelopmentGlobals(): void {
        Object.assign(window, {
            sceneFacadeService: this.sceneFacadeService,
            cameraControlsService: this.sceneFacadeService.cameraControls,
            objectSelectionService: this.sceneFacadeService.objectSelection,
            wasmLoaderService: this.wasmLoaderService,
            modeManagerService: this.modeManagerService,
            editModeControllerService: this.editModeControllerService,
            testingServicesReady: true,
        });
    }
}
