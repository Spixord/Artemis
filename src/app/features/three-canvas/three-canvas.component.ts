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
import { OverlayManagerService } from '../modeling/services/overlay/overlay-manager.service';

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
  private readonly overlayManagerService = inject(OverlayManagerService);

  private editModeOverlayVisible = false;
  private currentSelectedObject: any = null;
  private entries = new Map<string, any>();

  // pointer handlers bound for add/remove
  private pointerDownHandler = this.onPointerDown.bind(this);
  private pointerMoveHandler = this.onPointerMove.bind(this);

  private wasmProvider: ModeWasmProvider = {
    load: async () => {
      if (this.currentSelectedObject) {
        await this.overlayManagerService.createOverlayFor(
          this.currentSelectedObject,
        );
        const overlay = this.overlayManagerService.getOverlay(
          this.currentSelectedObject,
        );
        if (overlay?.vertex) {
          this.sceneFacadeService.sceneCore.scene.add(overlay.vertex);
        }
        if (overlay?.edge) {
          this.sceneFacadeService.sceneCore.scene.add(overlay.edge);
        }
        if (overlay?.face) {
          this.sceneFacadeService.sceneCore.scene.add(overlay.face);
        }
      }
    },

    unload: async () => {
      if (this.currentSelectedObject) {
        const overlay = this.overlayManagerService.getOverlay(
          this.currentSelectedObject,
        );
        if (overlay?.vertex) {
          this.sceneFacadeService.sceneCore.scene.remove(overlay.vertex);
        }
        if (overlay?.edge) {
          this.sceneFacadeService.sceneCore.scene.remove(overlay.edge);
        }
        if (overlay?.face) {
          this.sceneFacadeService.sceneCore.scene.remove(overlay.face);
        }
        this.overlayManagerService.removeOverlayFor(this.currentSelectedObject);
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

    // Initialize overlay resolution via manager (centralized)
    const c = this.canvasContainer.nativeElement;
    this.overlayManagerService.updateResolution(c.clientWidth, c.clientHeight);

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
      passive: true,
    });
    canvas.addEventListener('pointermove', this.pointerMoveHandler, {
      passive: true,
    });
  }

  private detachPointerHandlers(): void {
    const canvas = this.sceneFacadeService.sceneCore?.renderer?.domElement;
    if (!canvas) return;
    canvas.removeEventListener('pointerdown', this.pointerDownHandler);
    canvas.removeEventListener('pointermove', this.pointerMoveHandler);
  }

  private onPointerDown(event: PointerEvent): void {
    if (!this.modeManagerService.isMode(Mode.EDIT)) return;
    if (this.objectSelectionService.isSelectionLocked()) return;

    const rect =
      this.sceneFacadeService.sceneCore.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );

    const pickResult = this.overlayManagerService.pick(
      ndc,
      this.sceneFacadeService.sceneCore.camera,
      rect,
    );
    if (!pickResult) return;

    if (pickResult.type === 'vertex') {
      this.objectSelectionService.selectVertex(
        pickResult.object,
        pickResult.index,
      );
    } else if (pickResult.type === 'edge') {
      this.objectSelectionService.selectEdge(
        pickResult.object,
        pickResult.index,
      );
    } else if (pickResult.type === 'face') {
      this.objectSelectionService.selectFace(
        pickResult.object,
        pickResult.index,
      );
    }
  }

  private onPointerMove(event: PointerEvent): void {
    if (!this.modeManagerService.isMode(Mode.EDIT)) return;

    const rect =
      this.sceneFacadeService.sceneCore.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );

    const pickResult = this.overlayManagerService.pick(
      ndc,
      this.sceneFacadeService.sceneCore.camera,
      rect,
    );
    if (pickResult && pickResult.type === 'vertex') {
      this.objectSelectionService.hoverVertex(
        pickResult.object,
        pickResult.index,
      );
    } else {
      this.objectSelectionService.clearVertexHover();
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
      await this.overlayManagerService.createOverlayFor(targetObject);
      const handle = this.overlayManagerService.getOverlay(targetObject);

      if (handle?.vertex)
        this.sceneFacadeService.sceneCore.scene.add(handle.vertex);
      if (handle?.edge)
        this.sceneFacadeService.sceneCore.scene.add(handle.edge);
      if (handle?.face)
        this.sceneFacadeService.sceneCore.scene.add(handle.face);

      this.entries.set(targetObject.uuid, {
        overlay: handle,
        targetUuid: targetObject.uuid,
      });

      this.sceneFacadeService.render();
    } catch (error) {
      console.error('Failed to show topology overlay:', error);
    }
  }

  private hideTopologyOverlay(targetObject: any): void {
    if (!targetObject) return;

    const entry = this.entries.get(targetObject.uuid);
    if (entry) {
      const handle = entry.overlay as any;
      if (handle?.vertex)
        this.sceneFacadeService.sceneCore.scene.remove(handle.vertex);
      if (handle?.edge)
        this.sceneFacadeService.sceneCore.scene.remove(handle.edge);
      if (handle?.face)
        this.sceneFacadeService.sceneCore.scene.remove(handle.face);
      this.entries.delete(targetObject.uuid);
    }

    this.overlayManagerService.removeOverlayFor(targetObject);
    this.sceneFacadeService.render();
  }

  private hideAllTopologyOverlays(): void {
    for (const [uuid, entry] of this.entries.entries()) {
      const object =
        this.sceneFacadeService.sceneCore.scene.getObjectByProperty(
          'uuid',
          uuid,
        );
      if (object) this.hideTopologyOverlay(object);
    }
  }

  private animate(): void {
    requestAnimationFrame(() => this.animate());
    this.sceneFacadeService.render();

    if (this.editModeOverlayVisible && this.currentSelectedObject) {
      this.overlayManagerService.updateTransform(this.currentSelectedObject);
    }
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
      overlayManagerService: this.overlayManagerService,
      testingServicesReady: true,
    });
  }

  @HostListener('window:resize')
  onWindowResize(): void {
    const c = this.canvasContainer.nativeElement;
    const w = c.clientWidth;
    const h = c.clientHeight;
    this.sceneFacadeService.outlineEffect.onWindowResize(w, h);
    this.overlayManagerService.updateResolution(w, h);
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
      this.overlayManagerService.updateResolution(w, h);
      this.sceneFacadeService.render();
    }, 100);
  }

  public isWasmReady(): boolean {
    return this.wasmLoaderService.isInitialized();
  }

  public async ensureWasmInitialized(): Promise<boolean> {
    if (!this.wasmLoaderService.isInitialized()) {
      try {
        await this.wasmLoaderService.init();
        return true;
      } catch (error) {
        console.error('Failed to initialize WASM:', error);
        return false;
      }
    }
    return true;
  }

  ngOnDestroy(): void {
    this.subs.forEach((s) => s.unsubscribe());
    this.detachPointerHandlers();
    this.hideAllTopologyOverlays();
    this.overlayManagerService.removeOverlayFor(this.currentSelectedObject);
    this.sceneFacadeService.sceneCore.dispose();
  }
}
