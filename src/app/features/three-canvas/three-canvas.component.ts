import {
  AfterViewInit,
  Component,
  ElementRef,
  HostListener,
  inject,
  OnDestroy,
  OnInit,
  ViewChild,
} from '@angular/core';
import { Subscription } from 'rxjs';
import * as THREE from 'three';

import { SceneFacadeService } from '@services/scene/scene-facade.service';
import { LayoutService } from '@core/layout.service';
import {
  ModeManagerService,
  ModeWasmProvider,
} from '@core/mode/services/mode-manager.service';
import { Mode } from '@core/mode/models/mode.model';
import { WasmLoaderService } from '@features/modeling/services/wasm-loader.service';
import { ObjectSelectionService } from '@services/selection/object-selection.service';
import { OverlayService } from '../modeling/services/overlay/overlay.service';
import { OverlayType, SelectionResult } from '../modeling/types/overlay.types';

@Component({
  selector: 'app-three-canvas',
  templateUrl: './three-canvas.component.html',
})
export class ThreeCanvasComponent implements OnInit, AfterViewInit, OnDestroy {
  @ViewChild('canvasContainer', { static: true })
  canvasContainer!: ElementRef<HTMLDivElement>;

  private subs: Subscription[] = [];
  private readonly sceneFacadeService = inject(SceneFacadeService);
  private readonly layoutService = inject(LayoutService);
  private readonly modeManagerService = inject(ModeManagerService);
  private readonly wasmLoaderService = inject(WasmLoaderService);
  private readonly objectSelectionService = inject(ObjectSelectionService);
  private readonly overlayService = inject(OverlayService);

  private editModeOverlayVisible = false;
  private currentSelectedObject: any = null;
  private entries = new Map<string, any>();

  private pointerDownPos: { x: number; y: number } | null = null;
  private pointerDownId: number | null = null;
  private isDragging = false;
  private readonly dragThresholdPx = 5; // pixels
  // pointer handlers bound for add/remove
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

    const c = this.canvasContainer.nativeElement;

    // attach pointer handling now that renderer exists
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
    if (!this.modeManagerService.isMode(Mode.EDIT)) return;
    if (!this.objectSelectionService.isSelectionLocked()) return;

    const canvas = this.sceneFacadeService.sceneCore.renderer.domElement;
    const rect = canvas.getBoundingClientRect();

    // store starting position and pointer id
    this.pointerDownPos = {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
    };
    this.pointerDownId = event.pointerId;
    this.isDragging = false;

    // capture pointer so we continue to receive move/up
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
  }

  private onPointerUp(event: PointerEvent): void {
    // only handle the same pointer that started the press
    if (this.pointerDownId !== event.pointerId) {
      this.pointerDownPos = null;
      this.pointerDownId = null;
      this.isDragging = false;
      return;
    }

    const canvas = this.sceneFacadeService.sceneCore.renderer.domElement;
    const rect = canvas.getBoundingClientRect();
    const canvasStyle = getComputedStyle(canvas);
    const canvasWidth = parseInt(canvasStyle.width, 10);
    const canvasHeight = parseInt(canvasStyle.height, 10);

    // if it was a click (not a drag), perform pick
    if (!this.isDragging) {
      const ndc = new THREE.Vector2(
        ((event.clientX - rect.left) / canvasWidth) * 2 - 1,
        -((event.clientY - rect.top) / canvasHeight) * 2 + 1,
      );

      const pickResult = this.overlayService.pick(
        ndc,
        this.sceneFacadeService.sceneCore.camera,
      );

      if (!pickResult) {
        console.log('No element picked');
      } else {
        console.log('Picked:', pickResult);
        this.handlePickResult(pickResult);
      }
    }

    // release pointer capture and clear state
    try {
      (event.target as Element)?.releasePointerCapture?.(event.pointerId);
    } catch (e) {}
    this.pointerDownPos = null;
    this.pointerDownId = null;
    this.isDragging = false;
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
    this.showEditOverlay(true);
    this.editModeOverlayVisible = true;

    this.objectSelectionService.setSelectionLocked(true);
    this.sceneFacadeService.outlineEffect.setSelectedObjects([]);

    if (this.currentSelectedObject) {
      await this.showTopologyOverlay(this.currentSelectedObject);
    }
  }

  private exitEditMode(): void {
    this.showEditOverlay(false);
    this.editModeOverlayVisible = false;

    this.objectSelectionService.setSelectionLocked(false);
    const selectedObjects = this.objectSelectionService.getSelectedObjects();
    this.sceneFacadeService.outlineEffect.setSelectedObjects(
      selectedObjects.length > 0 ? selectedObjects : [],
    );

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

    requestAnimationFrame(() => {
      this.sceneFacadeService.render();
    });
  }

  private hideAllTopologyOverlays(): void {
    if (this.currentSelectedObject) {
      this.hideTopologyOverlay(this.currentSelectedObject);
    }
  }

  private animate(): void {
    requestAnimationFrame(() => this.animate());

    if (this.editModeOverlayVisible && this.currentSelectedObject) {
      this.overlayService.updateTransform(this.currentSelectedObject.uuid);
    }

    this.sceneFacadeService.render();
  }

  private showEditOverlay(show: boolean): void {
    const canvasElement = this.canvasContainer.nativeElement;
    if (show) {
      canvasElement.classList.add('edit-mode');
    } else {
      canvasElement.classList.remove('edit-mode');
    }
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
      testingServicesReady: true,
    });
  }

  @HostListener('window:resize')
  onWindowResize(): void {
    const c = this.canvasContainer.nativeElement;
    const w = c.clientWidth;
    const h = c.clientHeight;
    this.sceneFacadeService.outlineEffect.onWindowResize(w, h);
    this.overlayService.updateResolution(w, h);
  }

  public triggerResize(): void {
    setTimeout(() => {
      const c = this.canvasContainer.nativeElement;
      const w = c.clientWidth;
      const h = c.clientHeight;

      this.sceneFacadeService.sceneCore.camera.aspect = w / h;
      this.sceneFacadeService.sceneCore.camera.updateProjectionMatrix();
      this.sceneFacadeService.sceneCore.renderer.setSize(w, h);
      this.sceneFacadeService.outlineEffect.onWindowResize(w, h);
      this.overlayService.updateResolution(w, h);
      this.sceneFacadeService.render();
    }, 100);
  }

  ngOnDestroy(): void {
    this.subs.forEach((s) => s.unsubscribe());
    this.detachPointerHandlers();
    this.hideAllTopologyOverlays();
    this.overlayService.disposeAll();
    this.sceneFacadeService.sceneCore.dispose();
  }
}
