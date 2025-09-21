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

  private isWasmInitialized = false;
  private editModeOverlayVisible = false;

  private wasmProvider: ModeWasmProvider = {
    load: async () => {
      try {
        console.log('Loading WASM provider for edit mode...');

        // Initialize WASM if not already done
        if (!this.isWasmInitialized) {
          await this.wasmLoaderService.init();
          this.isWasmInitialized = true;
          console.log('WASM initialized for edit mode');
        }

        // TODO: Initialize edit mode specific UI/overlays
        // Example: vertex/edge/face selection handles, edit widgets, etc.
        // this.initEditModeOverlays();

        console.log('WASM provider loaded successfully');
      } catch (error) {
        console.error('Failed to load WASM provider:', error);
        // Fallback to non-WASM edit mode if needed
        throw error;
      }
    },

    unload: async () => {
      try {
        console.log('Unloading WASM provider...');

        // TODO: Clean up edit mode UI/overlays
        // Example: hide vertex handles, dispose edit widgets, etc.
        // this.cleanupEditModeOverlays();

        // Note: We don't dispose WASM module itself as it might be used by mesh creation
        // Only clean up edit-mode specific resources

        console.log('WASM provider unloaded successfully');
      } catch (error) {
        console.error('Failed to unload WASM provider:', error);
      }
    },

    enterObject: (canonicalId: string) => {
      console.log('Entering object for editing:', canonicalId);

      // TODO: Switch to object-level editing
      // Example:
      // - Hide other objects or make them semi-transparent
      // - Enable vertex/edge/face selection for the target object
      // - Show edit-specific UI panels
      // - Load object data into WASM editing context if needed

      // For now, just ensure the object is selected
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
      console.log('Exiting object editing mode');

      // TODO: Return to scene-level view
      // Example:
      // - Restore normal object visibility
      // - Disable vertex/edge/face selection
      // - Hide object-specific edit UI
      // - Clear WASM editing context

      // For now, just clear selection
      this.objectSelectionService.clearSelection();
    },
  };

  ngOnInit(): void {
    // Register provider so manager will call load/unload when mode switches
    this.modeManagerService.registerWasmProvider(this.wasmProvider);

    // Subscribe to mode changes
    this.subs.push(
      this.modeManagerService.mode$.subscribe((mode) => {
        this.handleModeChange(mode);
      }),
    );

    // Subscribe to object selection changes for edit mode
    this.subs.push(
      this.sceneFacadeService.getSelectedObject$.subscribe((selectedObject) => {
        this.handleObjectSelection(selectedObject);
      }),
    );
  }

  async ngAfterViewInit(): Promise<void> {
    await this.sceneFacadeService.initializeAll(
      this.canvasContainer.nativeElement,
    );

    // Pre-initialize WASM for better user experience
    this.preInitializeWasm();

    // Development/testing setup
    if (this.isDevelopmentEnvironment()) {
      this.setupDevelopmentGlobals();
    }

    this.subs.push(
      this.sceneFacadeService.getSelectedObject$.subscribe((sel) => {
        this.sceneFacadeService.outlineEffect.setSelectedObjects(
          sel ? [sel] : [],
        );
      }),
    );

    // Listen to sidebar width changes and trigger resize
    this.subs.push(
      this.layoutService.getLeftSidebarWidth$().subscribe(() => {
        this.triggerResize();
      }),
    );

    this.subs.push(
      this.layoutService.getRightSidebarWidth$().subscribe(() => {
        this.triggerResize();
      }),
    );

    this.animate();
  }

  private async preInitializeWasm(): Promise<void> {
    try {
      console.log('Pre-initializing WASM...');
      await this.wasmLoaderService.init();
      this.isWasmInitialized = true;
      console.log('WASM pre-initialization complete');
    } catch (error) {
      console.warn(
        'WASM pre-initialization failed, will fallback to Three.js:',
        error,
      );
    }
  }

  private handleModeChange(mode: Mode): void {
    switch (mode) {
      case Mode.EDIT:
        this.enterEditMode();
        break;
      case Mode.OBJECT:
      default:
        this.exitEditMode();
        break;
    }
  }

  private enterEditMode(): void {
    console.log('Entering edit mode');
    this.showEditOverlay(true);
    this.editModeOverlayVisible = true;

    // TODO: Enable edit mode specific features
    // Example:
    // - Show vertex/edge/face selection tools
    // - Change cursor style
    // - Enable edit mode shortcuts
    // - Show edit-specific panels
  }

  private exitEditMode(): void {
    console.log('Exiting edit mode');
    this.showEditOverlay(false);
    this.editModeOverlayVisible = false;

    // TODO: Disable edit mode specific features
    // Example:
    // - Hide edit tools
    // - Restore normal cursor
    // - Disable edit shortcuts
    // - Hide edit panels
  }

  private handleObjectSelection(selectedObject: any): void {
    // Only notify mode manager about object editing context when in edit mode
    if (this.modeManagerService.isMode(Mode.EDIT)) {
      const canonicalId = selectedObject?.userData?.canonicalId;
      if (canonicalId) {
        this.modeManagerService.notifyEnterObject(canonicalId);
      } else {
        this.modeManagerService.notifyExitObject();
      }
    }
  }

  private animate(): void {
    requestAnimationFrame(() => this.animate());
    this.sceneFacadeService.render();
  }

  private onUserSelectedObject(canonicalId: string | null): void {
    // This method should only be called for explicit user actions that should
    // trigger edit context changes, not for all selection changes
    if (canonicalId && this.modeManagerService.isMode(Mode.EDIT)) {
      this.modeManagerService.notifyEnterObject(canonicalId);
    } else if (this.modeManagerService.isMode(Mode.EDIT)) {
      this.modeManagerService.notifyExitObject();
    }
  }

  private showEditOverlay(show: boolean): void {
    // TODO: Implement UI changes for edit mode
    // Examples:
    // - Toggle CSS classes for edit mode styling
    // - Enable vertex handle render pass
    // - Show/hide edit mode toolbars
    // - Change viewport shading options

    console.log(`Edit overlay ${show ? 'shown' : 'hidden'}`);

    // Placeholder implementation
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
    (window as any).sceneFacadeService = this.sceneFacadeService;
    (window as any).cameraControlsService =
      this.sceneFacadeService.cameraControls;
    (window as any).objectSelectionService =
      this.sceneFacadeService.objectSelection;
    (window as any).wasmLoaderService = this.wasmLoaderService;
    (window as any).modeManagerService = this.modeManagerService;
    (window as any).testingServicesReady = true;

    // Expose useful debugging functions
    (window as any).switchToEditMode = () =>
      this.modeManagerService.setMode(Mode.EDIT);
    (window as any).switchToObjectMode = () =>
      this.modeManagerService.setMode(Mode.OBJECT);
    (window as any).getWasmStatus = () => ({
      initialized: this.isWasmInitialized,
      editModeVisible: this.editModeOverlayVisible,
      currentMode: this.modeManagerService.mode,
    });
  }

  @HostListener('window:resize')
  onWindowResize(): void {
    const c = this.canvasContainer.nativeElement;
    const w = c.clientWidth;
    const h = c.clientHeight;

    this.sceneFacadeService.outlineEffect.onWindowResize(w, h);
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
      this.sceneFacadeService.render();
    }, 100);
  }

  /**
   * Public method to check WASM status
   */
  public isWasmReady(): boolean {
    return this.isWasmInitialized;
  }

  /**
   * Public method to force WASM initialization if needed
   */
  public async ensureWasmInitialized(): Promise<boolean> {
    if (!this.isWasmInitialized) {
      try {
        await this.wasmLoaderService.init();
        this.isWasmInitialized = true;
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
    this.sceneFacadeService.sceneCore.dispose();
  }
}
