import {AfterViewInit, Component, ElementRef, HostListener, inject, OnDestroy, OnInit, ViewChild,} from '@angular/core';
import {Subscription} from 'rxjs';
import * as THREE from 'three';

import {SceneFacadeService} from '@services/scene/scene-facade.service';
import {LayoutService} from '@services/core/layout.service';
import {ModeManagerService, ModeWasmProvider,} from '@core/mode/services/mode-manager.service';
import {Mode} from '@core/mode/models/mode.model';
import {WasmLoaderService} from '@core/domains/modeling/services/wasm-loader.service';
import {ObjectSelectionService} from '@services/selection/object-selection.service';
import {OverlayType, SelectionResult,} from '@core/domains/modeling/types/overlay.types';
import {EditModeControllerService} from '@core/tools/services/edit-mode-controller.service';
import {OverlayService} from '@core/domains/modeling/services/overlay/overlay.service';
import {OverlayControllerService} from '@core/domains/modeling/services/overlay/overlay-controller.service';
import {ViewportGizmo} from 'three-viewport-gizmo';
import {SceneCoreService} from '@services/scene/scene-core.service';
import {CameraControlsService} from '@services/core/camera-controls.service';

@Component({
  selector: 'app-three-canvas',
  templateUrl: './three-canvas.component.html',
})
export class ThreeCanvasComponent implements OnInit, AfterViewInit, OnDestroy {
  @ViewChild('canvasContainer', { static: true })
  canvasContainer!: ElementRef<HTMLDivElement>;

  private _gizmo!: ViewportGizmo;
  private readonly GIZMO_MARGIN = 8;
  private layoutSub: Subscription | null = null;

  private subs: Subscription[] = [];
  private readonly sceneFacadeService = inject(SceneFacadeService);
  private readonly sceneCoreService = inject(SceneCoreService);
  private readonly cameraControlsService = inject(CameraControlsService);
  private readonly layoutService = inject(LayoutService);
  private readonly modeManagerService = inject(ModeManagerService);
  private readonly wasmLoaderService = inject(WasmLoaderService);
  private readonly objectSelectionService = inject(ObjectSelectionService);
  private readonly overlayService = inject(OverlayService);
  private readonly editModeControllerService = inject(
    EditModeControllerService,
  );
  private readonly overlayControllerService = inject(OverlayControllerService);

  private editModeOverlayVisible = false;
  private currentSelectedObject: any = null;

  // Pointer/drag tracking
  private pointerDownPos: { x: number; y: number } | null = null;
  private pointerDownId: number | null = null;
  private isDragging = false;
  private readonly dragThresholdPx = 5;

  // Gizmo dragging state
  private isDraggingGizmo = false;
  private gizmoRaycaster = new THREE.Raycaster();

  // Bound handlers
  private pointerMoveHandler = this.onPointerMove.bind(this);
  private pointerUpHandler = this.onPointerUp.bind(this);
  private pointerDownHandler = this.onPointerDown.bind(this);

  private wasmProvider: ModeWasmProvider = {
    load: async () => {
      if (this.currentSelectedObject) {
        await this.overlayService.createOverlay(this.currentSelectedObject);
        this.overlayService.addToScene(
          this.currentSelectedObject.uuid,
          this.sceneFacadeService.sceneCore.scene,
        );
      }
    },

    unload: async () => {
      if (this.currentSelectedObject) {
        this.overlayService.removeFromScene(
          this.currentSelectedObject.uuid,
          this.sceneFacadeService.sceneCore.scene,
        );
        this.overlayService.dispose(this.currentSelectedObject.uuid);
      }
    },

    enterObject: (canonicalId: string) => {
      const scene = this.sceneFacadeService.sceneCore.scene;
      const targetObject = scene.getObjectByProperty(
        'userData.canonicalId',
        canonicalId,
      );
      if (targetObject) {
        this.objectSelectionService.selectObject(targetObject);
      }
    },

    exitObject: () => {
      this.objectSelectionService.clearSelection();
    },
  };

  ngOnInit(): void {
    this.modeManagerService.registerWasmProvider(this.wasmProvider);

    this.subs.push(
      this.modeManagerService.mode$.subscribe((mode) => {
        this.handleModeChange(mode);
      }),
      this.objectSelectionService
        .getSelectedObject$()
        .subscribe((selectedObject) => {
          this.handleObjectSelection(selectedObject);
        }),
    );

    this.modeManagerService.setModeValidator((targetMode: Mode) => {
      if (targetMode === Mode.EDIT) {
        return this.currentSelectedObject !== null;
      }
      return true;
    });
  }

  async ngAfterViewInit(): Promise<void> {
    await this.wasmLoaderService.init();

    await this.sceneFacadeService.initializeAll(
      this.canvasContainer.nativeElement,
    );

    this.initiliazeGizmo();

    this.attachPointerHandlers();

    if (this.isDevelopmentEnvironment()) {
      this.setupDevelopmentGlobals();
    }

    this.subs.push(
      this.layoutService.getLeftSidebarWidth$().subscribe(() => {
        this.triggerResize();
      }),
      this.layoutService.getRightSidebarWidth$().subscribe(() => {
        this.triggerResize();
      }),
    );

    this.animate();
  }

  private attachPointerHandlers(): void {
    const canvas = this.sceneFacadeService.sceneCore?.renderer?.domElement;
    if (!canvas) return;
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
    if (!canvas) return;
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
        this.gizmoRaycaster.setFromCamera(
          ndc,
          this.sceneFacadeService.sceneCore.camera,
        );
        const intersections = this.gizmoRaycaster.intersectObject(
          gizmoObject,
          true,
        );

        if (intersections.length > 0) {
          event.preventDefault();
          event.stopPropagation();
          this.isDraggingGizmo = true;

          const screenPos = new THREE.Vector2(
            event.clientX - rect.left,
            event.clientY - rect.top,
          );
          this.editModeControllerService.handleGizmoDragStart(screenPos);

          try {
            (event.target as Element)?.setPointerCapture?.(event.pointerId);
          } catch (e) {}
          return;
        }
      }
    }

    try {
      (event.target as Element)?.setPointerCapture?.(event.pointerId);
    } catch (e) {}
  }

  private onPointerMove(event: PointerEvent): void {
    if (this.pointerDownPos === null || this.pointerDownId !== event.pointerId)
      return;

    const canvas = this.sceneFacadeService.sceneCore.renderer.domElement;
    const rect = canvas.getBoundingClientRect();
    const dx = event.clientX - rect.left - this.pointerDownPos.x;
    const dy = event.clientY - rect.top - this.pointerDownPos.y;
    const distSq = dx * dx + dy * dy;

    if (distSq > this.dragThresholdPx * this.dragThresholdPx) {
      this.isDragging = true;
    }

    if (
      this.isDraggingGizmo &&
      this.editModeControllerService.isOperationActive()
    ) {
      const screenPos = new THREE.Vector2(
        event.clientX - rect.left,
        event.clientY - rect.top,
      );
      this.editModeControllerService.handleGizmoDrag(
        screenPos,
        this.sceneFacadeService.sceneCore.camera,
      );
    }
  }

  private onPointerUp(event: PointerEvent): void {
    if (this.pointerDownId !== event.pointerId) {
      this.resetPointerState();
      return;
    }

    const canvas = this.sceneFacadeService.sceneCore.renderer.domElement;
    const rect = canvas.getBoundingClientRect();
    const canvasStyle = getComputedStyle(canvas);
    const canvasWidth = parseInt(canvasStyle.width, 10);
    const canvasHeight = parseInt(canvasStyle.height, 10);

    if (this.isDraggingGizmo) {
      this.editModeControllerService.finishOperation();
      this.isDraggingGizmo = false;
    } else if (!this.isDragging) {
      const ndc = new THREE.Vector2(
        ((event.clientX - rect.left) / canvasWidth) * 2 - 1,
        -((event.clientY - rect.top) / canvasHeight) * 2 + 1,
      );

      const pickResult = this.overlayService.pick(
        ndc,
        this.sceneFacadeService.sceneCore.camera,
      );

      if (pickResult) {
        console.log('Picked:', pickResult);
        this.handlePickResult(pickResult);
      }
    }

    try {
      (event.target as Element)?.releasePointerCapture?.(event.pointerId);
    } catch (e) {}

    this.resetPointerState();
  }

  private resetPointerState(): void {
    this.pointerDownPos = null;
    this.pointerDownId = null;
    this.isDragging = false;
    this.isDraggingGizmo = false;
  }

  private initiliazeGizmo(): void {
    this._gizmo = new ViewportGizmo(
      this.sceneCoreService.camera,
      this.sceneCoreService.renderer,
    );

    // CRITICAL: The gizmo creates a DOM element that must be added to the UI tree
    const gizmoDom = (this._gizmo as any).domElement;
    if (gizmoDom) {
      this.canvasContainer.nativeElement.appendChild(gizmoDom);
      gizmoDom.style.position = 'absolute';
      gizmoDom.style.top = '0';
      gizmoDom.style.right = `${this.GIZMO_MARGIN}px`;
      gizmoDom.style.zIndex = '100';
    }

    this._gizmo.attachControls(this.cameraControlsService.controls);

    this.layoutSub = this.layoutService
      .getRightSidebarWidth$()
      .subscribe((px) => {
        if (gizmoDom) {
          gizmoDom.style.right = `${this.GIZMO_MARGIN + px}px`;
        }
      });
  }

  public renderGizmo(): void {
    this._gizmo.update();
    this._gizmo.render();
  }

  public disposeGizmo(): void {
    this.layoutSub?.unsubscribe();
    this.layoutSub = null;

    try {
      (this._gizmo as any)?.detachControls?.();
      (this._gizmo as any)?.dispose?.();
    } catch {
      const maybeDom =
        (this._gizmo as any)?.domElement ??
        (this._gizmo as any)?.renderer?.domElement;
      if (maybeDom && maybeDom.parentNode)
        maybeDom.parentNode.removeChild(maybeDom);
    }

    this._gizmo = null as any;
  }

  private getNormalizedDeviceCoordinates(
    screenX: number,
    screenY: number,
    canvas: HTMLCanvasElement,
  ): THREE.Vector2 {
    const rect = canvas.getBoundingClientRect();
    const canvasStyle = getComputedStyle(canvas);
    const canvasWidth = parseInt(canvasStyle.width, 10);
    const canvasHeight = parseInt(canvasStyle.height, 10);

    return new THREE.Vector2(
      (screenX / canvasWidth) * 2 - 1,
      -(screenY / canvasHeight) * 2 + 1,
    );
  }

  private handlePickResult(result: SelectionResult): void {
    switch (result.type) {
      case OverlayType.VERTEX:
        this.objectSelectionService.selectVertex(result.object, result.index);
        break;
      case OverlayType.EDGE:
        this.objectSelectionService.selectEdge(result.object, result.index);
        break;
      case OverlayType.FACE:
        this.objectSelectionService.selectFace(result.object, result.index);
        break;
    }
  }

  private handleModeChange(mode: Mode): void {
    if (mode === Mode.EDIT) {
      this.enterEditMode();
    } else {
      this.exitEditMode();
    }
  }

  private async enterEditMode(): Promise<void> {
    this.editModeOverlayVisible = true;
    this.objectSelectionService.setSelectionLocked(true);
    this.sceneFacadeService.outlineEffect.setSelectedObjects([]);

    if (this.currentSelectedObject) {
      await this.showTopologyOverlay(this.currentSelectedObject);
      // Restore persisted overlay type
      this.overlayControllerService.restorePersistedType(
        this.currentSelectedObject.uuid,
      );
    }
  }

  private exitEditMode(): void {
    this.editModeOverlayVisible = false;
    this.objectSelectionService.setSelectionLocked(false);
    const selectedObjects = this.objectSelectionService.getSelectedObjects();
    this.sceneFacadeService.outlineEffect.setSelectedObjects(
      selectedObjects.length > 0 ? selectedObjects : [],
    );

    // Clear any active gizmo
    this.editModeControllerService.clearGizmo();

    this.hideAllTopologyOverlays();
  }

  private async handleObjectSelection(selectedObject: any): Promise<void> {
    const previousObject = this.currentSelectedObject;
    this.currentSelectedObject = selectedObject;

    if (this.modeManagerService.isMode(Mode.EDIT)) {
      if (previousObject) {
        this.hideTopologyOverlay(previousObject);
      }

      if (selectedObject) {
        await this.showTopologyOverlay(selectedObject);
        const canonicalId = selectedObject?.userData?.canonicalId;
        if (canonicalId) {
          this.modeManagerService.notifyEnterObject(canonicalId);
        }
      } else {
        this.modeManagerService.notifyExitObject();
      }
    }
  }

  private async showTopologyOverlay(targetObject: any): Promise<void> {
    if (!targetObject) return;

    try {
      await this.overlayService.createOverlay(targetObject);
      this.overlayService.addToScene(
        targetObject.uuid,
        this.sceneFacadeService.sceneCore.scene,
      );

      requestAnimationFrame(() => {
        this.sceneFacadeService.render();
        // this.renderGizmo();
      });
    } catch (error) {
      console.error('Failed to show overlay:', error);
    }
  }

  private hideTopologyOverlay(targetObject: any): void {
    if (!targetObject) return;

    this.overlayService.removeFromScene(
      targetObject.uuid,
      this.sceneFacadeService.sceneCore.scene,
    );
    this.overlayService.dispose(targetObject.uuid);

    requestAnimationFrame(async () => {
      await this.sceneFacadeService.render();
      // this.renderGizmo();
    });
  }

  private hideAllTopologyOverlays(): void {
    if (this.currentSelectedObject) {
      this.hideTopologyOverlay(this.currentSelectedObject);
    }
  }

  private async animate(): Promise<void> {
    requestAnimationFrame(() => this.animate());

    // Update gizmo billboard facing
    if (this.editModeControllerService.isOperationActive()) {
      const gizmoManager = (this.editModeControllerService as any)
        .gizmoManagerService;
      if (gizmoManager) {
        gizmoManager.updateGizmoFacing(
          this.sceneFacadeService.sceneCore.camera,
        );
      }
    }

    if (this.editModeOverlayVisible && this.currentSelectedObject) {
      this.overlayService.updateTransform(this.currentSelectedObject.uuid);

      if (this.editModeControllerService.isOperationActive()) {
        const handle = this.overlayService.getOverlayHandle(
          this.currentSelectedObject.uuid,
        );
        if (handle) {
          const faceLayer = handle.layers.get(OverlayType.FACE);
          if (faceLayer && 'syncWithMesh' in faceLayer) {
            (faceLayer as any).syncWithMesh(this.currentSelectedObject);
          }
        }
      }
    }

    await this.sceneFacadeService.render();
    // this.renderGizmo();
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

  @HostListener('window:resize')
  onWindowResize(): void {
    const c = this.canvasContainer.nativeElement;
    const w = c.clientWidth;
    const h = c.clientHeight;
    this.sceneFacadeService.outlineEffect.onWindowResize();
    this.overlayService.updateResolution(w, h);
  }

  public triggerResize(): void {
    setTimeout(async () => {
      const c = this.canvasContainer.nativeElement;
      const w = c.clientWidth;
      const h = c.clientHeight;

      this.sceneFacadeService.sceneCore.camera.aspect = w / h;
      this.sceneFacadeService.sceneCore.camera.updateProjectionMatrix();
      this.sceneFacadeService.sceneCore.renderer.setSize(w, h);
      this.sceneFacadeService.outlineEffect.onWindowResize();
      this.overlayService.updateResolution(w, h);
      await this.sceneFacadeService.render();
      // this.renderGizmo();
    }, 100);
  }

  ngOnDestroy(): void {
    this.subs.forEach((s) => s.unsubscribe());
    this.detachPointerHandlers();
    this.hideAllTopologyOverlays();
    this.overlayService.disposeAll();
    this.disposeGizmo();
    this.sceneFacadeService.sceneCore.dispose();
  }
}
