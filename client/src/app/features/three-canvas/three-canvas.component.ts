import {
    AfterViewInit,
    ChangeDetectionStrategy,
    Component,
    ElementRef,
    inject,
    input,
    OnDestroy,
    OnInit,
    viewChild,
} from '@angular/core';
import { Subscription } from 'rxjs';

import { SceneFacadeService } from '@services/scene/scene-facade.service';
import { ModeManagerService } from '@core/mode/services/mode-manager.service';
import { Mode } from '@core/mode/models/mode.model';
import { WasmLoaderService } from '@services/core/wasm-loader.service';
import { ObjectSelectionService } from '@services/selection/object-selection.service';
import { EditModeControllerService } from '@core/mode/services/edit-mode-controller.service';
import { OverlayService } from '@core/domains/modeling/services/overlay/overlay.service';
import { OverlayControllerService } from '@core/domains/modeling/services/overlay/overlay-controller.service';
import { ContextMenuDirective } from '@directives/context-menu.directive';
import { RendererService } from '@services/core/renderer.service';
import { NodeDrillDownService } from '@core/domains/node-graph/services/node-drilldown.service';
import { DomainRegistryService } from '@core/domains/node-graph/services/domain-registry.service';
import { TapeExecutorService } from '@core/domains/node-graph/services/tape-executor.service';
import { ModelingGraphBootstrapService } from '@core/domains/modeling/services/modeling-graph-bootstrap.service';
import { NONE } from '@core/domains/node-graph/types/node-graph.types';
import { ViewportIdService } from '@core/workspace/services/viewport-id.service';
import { ViewportExecutionContextService } from '@core/workspace/services/viewport-context.service';
import { ToolOperationSessionService } from '@core/tools/services/tool-operation-session.service';
import { OperationBeginContext } from '@core/tools/types/operation.types';
import { DebugPanelComponent } from '@core/debugging/components/debug-panel.component';
import { ViewportGizmoComponent } from '@components/viewport-gizmo/viewport-gizmo.component';
import { GraphCoreService } from '@core/domains/node-graph/services/graph-core.service';
import { GraphSessionService } from '@core/domains/node-graph/services/graph-session.service';
import { InfiniteDragDirective } from '@directives/infinite-drag.directive';
import { CameraControlsService } from '@services/core/camera-controls.service';
import { InfiniteDragEndReason, InfiniteDragMove, InfiniteDragStart } from '@directives/infinite-drag.types';

@Component({
    changeDetection: ChangeDetectionStrategy.OnPush,
    selector: 'app-three-canvas',
    templateUrl: './three-canvas.component.html',
    imports: [ContextMenuDirective, DebugPanelComponent, ViewportGizmoComponent, InfiniteDragDirective],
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
    private readonly viewportContextService = inject(ViewportExecutionContextService);
    private readonly toolOperationSessionService = inject(ToolOperationSessionService);
    private readonly graphCoreService = inject(GraphCoreService);
    private readonly graphSessionService = inject(GraphSessionService);
    private readonly cameraControlsService = inject(CameraControlsService);

    // Pointer/drag tracking
    private pointerDownPos: { x: number; y: number } | null = null;
    private pointerDownId: number | null = null;
    private isDragging = false;
    private readonly dragThresholdPx = 5;

    private isSceneReady = false;

    private animRafId: number | null = null;
    private destroyed = false;

    // Bound handlers
    private pointerMoveHandler = this.onPointerMove.bind(this);
    private pointerUpHandler = this.onPointerUp.bind(this);
    private pointerDownHandler = this.onPointerDown.bind(this);

    readonly viewportId = input<number>(ViewportIdService.NONE);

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
        this.viewportContextService.setViewportId(this.viewportId());

        await this.sceneFacadeService.initializeAll(this.canvasContainer()!.nativeElement, this.viewportId());

        await this.tapeExecutorService.execute('topology');

        this.rendererService.startLoop(this.viewportId(), this.sceneFacadeService.camera);

        this.attachPointerHandlers();

        if (this.isDevelopmentEnvironment()) {
            this.setupDevelopmentGlobals();
        }
        this.animate(); // no longer async, no longer awaited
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
        this.rendererService.updateResolution?.(this.viewportId(), width, height);
        this.sceneFacadeService.render().catch(() => {
            /* empty */
        });
    }

    ngOnDestroy(): void {
        this.destroyed = true;
        this.toolOperationSessionService.cancelActive();
        if (this.animRafId !== null) {
            cancelAnimationFrame(this.animRafId);
            this.animRafId = null;
        }
        this.subs.forEach((s) => s.unsubscribe());
        this.detachPointerHandlers();
        this.overlayService.disposeAll();
        this.disposeGizmo();
        this.sceneFacadeService.disposeViewport(this.viewportId(), this.canvasContainer()!.nativeElement);
    }

    private attachPointerHandlers(): void {
        const el = this.canvasContainer()?.nativeElement;
        if (!el) {
            return;
        }
        el.addEventListener('pointerdown', this.pointerDownHandler, { passive: false });
        el.addEventListener('pointermove', this.pointerMoveHandler, { passive: true });
        el.addEventListener('pointerup', this.pointerUpHandler, { passive: true });
        el.addEventListener('pointercancel', this.pointerUpHandler, { passive: true });
    }

    private detachPointerHandlers(): void {
        const el = this.canvasContainer()?.nativeElement;
        if (!el) {
            return;
        }
        el.removeEventListener('pointerdown', this.pointerDownHandler);
        el.removeEventListener('pointermove', this.pointerMoveHandler);
        el.removeEventListener('pointerup', this.pointerUpHandler);
        el.removeEventListener('pointercancel', this.pointerUpHandler);
    }

    private getActiveCanvas(): HTMLCanvasElement {
        return this.rendererService.getCanvas(this.viewportId());
    }

    private onPointerDown(event: PointerEvent): void {
        const canvas = this.getActiveCanvas();
        const rect = canvas.getBoundingClientRect();

        this.pointerDownPos = { x: event.clientX - rect.left, y: event.clientY - rect.top };
        this.pointerDownId = event.pointerId;
        this.isDragging = false;

        const operationContext = this.buildOperationContext(event, canvas, rect);
        if (this.toolOperationSessionService.pointerDown(operationContext)) {
            event.preventDefault();
            event.stopPropagation();
        }

        try {
            (event.target as Element)?.setPointerCapture?.(event.pointerId);
        } catch {
            /* empty */
        }
    }

    private onPointerMove(event: PointerEvent): void {
        if (this.pointerDownPos === null || this.pointerDownId !== event.pointerId) {
            return;
        }

        const canvas = this.getActiveCanvas();
        const rect = canvas.getBoundingClientRect();
        const dx = event.clientX - rect.left - this.pointerDownPos.x;
        const dy = event.clientY - rect.top - this.pointerDownPos.y;

        if (dx * dx + dy * dy > this.dragThresholdPx * this.dragThresholdPx) {
            this.isDragging = true;
        }

        if (this.toolOperationSessionService.isActive()) {
            const operationContext = this.buildOperationContext(event, canvas, rect);
            this.toolOperationSessionService.pointerMove(operationContext);
        }
    }

    private onPointerUp(event: PointerEvent): void {
        if (this.pointerDownId !== event.pointerId) {
            this.resetPointerState();
            return;
        }

        const canvas = this.getActiveCanvas();
        const rect = canvas.getBoundingClientRect();

        if (this.toolOperationSessionService.isActive()) {
            const operationContext = this.buildOperationContext(event, canvas, rect);
            void this.toolOperationSessionService.pointerUp(operationContext).then((handled) => {
                if (handled) {
                    this.tapeExecutorService.execute('topology', 'viewport').catch((err) => console.error(err));
                }
            });
        } else if (!this.isDragging && this.modeManagerService.isMode(Mode.EDIT)) {
            const pixelX = Math.max(
                0,
                Math.min(canvas.width - 1, Math.floor(((event.clientX - rect.left) * canvas.width) / rect.width)),
            );
            const pixelY = Math.max(
                0,
                Math.min(canvas.height - 1, Math.floor(((event.clientY - rect.top) * canvas.height) / rect.height)),
            );
            this.wasmLoaderService.queueSelectionPick(pixelX, pixelY, event.shiftKey);
            this.tapeExecutorService.execute('topology', 'viewport').catch((err) => console.error(err));
        }

        try {
            (event.target as Element)?.releasePointerCapture?.(event.pointerId);
        } catch {
            /* empty */
        }
        this.resetPointerState();
    }

    private resetPointerState(): void {
        this.pointerDownPos = null;
        this.pointerDownId = null;
        this.isDragging = false;
    }

    onInfiniteDragStarted(event: InfiniteDragStart): void {
        /*
         * This is important for left-mouse camera dragging.
         *
         * onPointerDown() may already have established the normal
         * viewport interaction state. Mark this as a drag so that
         * pointerup cannot later be interpreted as a selection click.
         */
        this.isDragging = true;

        this.cameraControlsService.beginInfiniteDrag(this.viewportId(), event);
    }

    onInfiniteDragMoved(event: InfiniteDragMove): void {
        this.cameraControlsService.moveInfiniteDrag(this.viewportId(), event);
    }

    onInfiniteDragEnded(reason: InfiniteDragEndReason): void {
        /*
         * Do NOT reset isDragging here.
         *
         * For a left-button drag, ThreeCanvasComponent still needs
         * the eventual pointerup to reset its own pointer state.
         */
        this.cameraControlsService.endInfiniteDrag(this.viewportId(), reason);
    }

    readonly canStartCameraDrag = (event: InfiniteDragStart): boolean => {
        /*
         * Middle/right are camera navigation gestures and remain
         * available even while a tool is active.
         *
         * Plain left drag only becomes camera navigation when there
         * isn't an active modeling operation.
         */
        if (event.button !== 0) {
            return true;
        }

        return !this.toolOperationSessionService.isActive();
    };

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
            const nodeUuid = this.graphCoreService.getNodeUuidById(nodeId);
            if (!nodeUuid) {
                console.error('[ThreeCanvasComponent] No uuid indexed for nodeId', nodeId);
                return;
            }

            const label = this.graphSessionService.currentGraph.nodes.get(nodeId)?.name ?? 'Object';

            this.nodeDrillDownService.push({
                label,
                domain: 'Geometry',
                nodeUuid,
                nodeId,
            });

            await this.modelingGraphBootstrapService.openObjectModelGraph(Number(nodeId));
            await this.tapeExecutorService.execute('topology', 'viewport');

            if (objectHandle !== NONE) {
                await this.showTopologyOverlay(objectHandle);
            }
        }
    }

    private async exitEditMode(): Promise<void> {
        if (!this.isSceneReady) {
            return;
        }

        this.objectSelectionService.setSelectionLocked(false);

        if (this.nodeDrillDownService.isNested()) {
            this.nodeDrillDownService.pop();
            this.domainRegistryService.switchDomain('Geometry');
        }

        this.tapeExecutorService.clearDisplayNode();
        this.tapeExecutorService.invalidate(); // drop stale cache key
        await this.tapeExecutorService.execute('topology', 'viewport');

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

    private buildOperationContext(
        event: PointerEvent,
        canvas: HTMLCanvasElement,
        rect: DOMRect,
    ): OperationBeginContext {
        return {
            viewportId: this.viewportId(),
            scene: this.sceneFacadeService.sceneCore.scene,
            camera: this.sceneFacadeService.sceneCore.camera,
            canvas,
            pointerId: event.pointerId,
            clientX: event.clientX,
            clientY: event.clientY,
            shiftKey: event.shiftKey,
            render: () => this.sceneFacadeService.render(),
        };
    }

    private animate(): void {
        if (this.destroyed) {
            return;
        }
        this.animRafId = requestAnimationFrame(() => this.animate());
        this.editModeControllerService.updateGizmoFacing(this.sceneFacadeService.sceneCore.camera);
        this.sceneFacadeService.render().catch(() => {});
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
