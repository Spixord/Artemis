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

import { SceneFacadeService } from '@services/scene/scene-facade.service';
import { LayoutService } from '@core/layout.service';
import {
  ModeManagerService,
  ModeWasmProvider,
} from '@core/mode/services/mode-manager.service';
import { Mode } from '@core/mode/models/mode.model';
import { WasmLoaderService } from '@features/modeling/services/wasm-loader.service';
import { ObjectSelectionService } from '@services/selection/object-selection.service';
import { TopologyOverlayService } from '@features/modeling/services/topology-overlay.service';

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
  private readonly topologyOverlayService = inject(TopologyOverlayService);

  private editModeOverlayVisible = false;
  private currentSelectedObject: any = null;

  private wasmProvider: ModeWasmProvider = {
    load: async () => {
      if (this.currentSelectedObject) {
        await this.showTopologyOverlay(this.currentSelectedObject);
      }
    },

    unload: async () => {
      this.hideAllTopologyOverlays();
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
      this.sceneFacadeService.getSelectedObject$.subscribe((selectedObject) => {
        this.handleObjectSelection(selectedObject);
      }),
    );

    // Set up mode validation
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

    // Initialize overlay resolution
    const c = this.canvasContainer.nativeElement;
    this.topologyOverlayService.updateResolution(c.clientWidth, c.clientHeight);

    if (this.isDevelopmentEnvironment()) {
      this.setupDevelopmentGlobals();
    }

    this.subs.push(
      this.sceneFacadeService.getSelectedObject$.subscribe((sel) => {
        if (!this.editModeOverlayVisible) {
          this.sceneFacadeService.outlineEffect.setSelectedObjects(
            sel ? [sel] : [],
          );
        }
      }),
      this.layoutService.getLeftSidebarWidth$().subscribe(() => {
        this.triggerResize();
      }),
      this.layoutService.getRightSidebarWidth$().subscribe(() => {
        this.triggerResize();
      }),
    );

    this.animate();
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

    // Lock the current selection and disable outline effect
    this.objectSelectionService.setSelectionLocked(true);
    this.sceneFacadeService.outlineEffect.setSelectedObjects([]);

    if (this.currentSelectedObject) {
      await this.showTopologyOverlay(this.currentSelectedObject);
    }
  }

  private exitEditMode(): void {
    this.showEditOverlay(false);
    this.editModeOverlayVisible = false;

    // Unlock selection and restore outline effect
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
      const overlay =
        await this.topologyOverlayService.createTopologyOverlay(targetObject);
      if (overlay) {
        this.sceneFacadeService.sceneCore.scene.add(overlay);
        this.sceneFacadeService.render();
      }
    } catch (error) {
      console.error('Failed to show topology overlay:', error);
    }
  }

  private hideTopologyOverlay(targetObject: any): void {
    if (!targetObject) return;

    const overlay =
      this.topologyOverlayService.getTopologyOverlay(targetObject);
    if (overlay) {
      this.sceneFacadeService.sceneCore.scene.remove(overlay);
      this.topologyOverlayService.removeTopologyOverlay(targetObject);
      this.sceneFacadeService.render();
    }
  }

  private hideAllTopologyOverlays(): void {
    const scene = this.sceneFacadeService.sceneCore.scene;
    scene.traverse((object) => {
      if (object.userData['geometryType']) {
        this.hideTopologyOverlay(object);
      }
    });
  }

  private animate(): void {
    requestAnimationFrame(() => this.animate());
    this.sceneFacadeService.render();

    if (this.editModeOverlayVisible && this.currentSelectedObject) {
      this.topologyOverlayService.updateOverlayTransform(
        this.currentSelectedObject,
      );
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
      topologyOverlayService: this.topologyOverlayService,
      testingServicesReady: true,
      switchToEditMode: () => this.modeManagerService.setMode(Mode.EDIT),
      switchToObjectMode: () => this.modeManagerService.setMode(Mode.OBJECT),
      getWasmStatus: () => ({
        initialized: this.wasmLoaderService.isInitialized(),
        editModeVisible: this.editModeOverlayVisible,
        currentMode: this.modeManagerService.mode,
      }),
      toggleTopologyOverlay: () => {
        if (this.currentSelectedObject) {
          const existing = this.topologyOverlayService.getTopologyOverlay(
            this.currentSelectedObject,
          );
          if (existing) {
            this.hideTopologyOverlay(this.currentSelectedObject);
          } else {
            this.showTopologyOverlay(this.currentSelectedObject);
          }
        }
      },
      setOverlayThickness: (thickness: number) => {
        this.topologyOverlayService.setThickness(thickness);
      },
      setOverlayColor: (color: number) => {
        this.topologyOverlayService.setColor(color);
      },
    });
  }

  @HostListener('window:resize')
  onWindowResize(): void {
    const c = this.canvasContainer.nativeElement;
    const w = c.clientWidth;
    const h = c.clientHeight;
    this.sceneFacadeService.outlineEffect.onWindowResize(w, h);
    this.topologyOverlayService.updateResolution(w, h);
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
      this.topologyOverlayService.updateResolution(w, h);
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
    this.hideAllTopologyOverlays();
    this.topologyOverlayService.ngOnDestroy();
    this.sceneFacadeService.sceneCore.dispose();
  }
}
