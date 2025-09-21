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

  private wasmProvider: ModeWasmProvider = {
    load: async () => {
      // lazy load your wasm bundle/module and initialize modeller UI layers
      // example:
      // await wasmLoader.init();
      // this.modeller = wasmLoader.createModeller({ canvas, glContext, ... });
      console.log('WASM provider load called (implement loader)');
    },
    unload: async () => {
      // shutdown modeller, free memory, hide edit widgets
      // await this.modeller?.dispose();
      console.log('WASM provider unload called (implement cleanup)');
    },
    enterObject: (canonicalId: string) => {
      // optional: tell modeller which object to open for editing
      console.log('enter object', canonicalId);
    },
    exitObject: () => {
      console.log('exit object');
    },
  };

  ngOnInit(): void {
    // register provider so manager will call load/unload when mode switches
    this.modeManagerService.registerWasmProvider(this.wasmProvider);

    this.subs.push(
      this.modeManagerService.mode$.subscribe((m) => {
        if (m === Mode.EDIT) {
          this.showEditOverlay(true);
        } else {
          this.showEditOverlay(false);
        }
      }),
    );
  }

  async ngAfterViewInit(): Promise<void> {
    await this.sceneFacadeService.initializeAll(
      this.canvasContainer.nativeElement,
    );

    if (
      typeof window !== 'undefined' &&
      (typeof (window as any).playwright !== 'undefined' ||
        typeof (window as any).playwrightVersion !== 'undefined' ||
        (location.hostname === 'localhost' && location.port === '4200'))
    ) {
      (window as any).sceneFacadeService = this.sceneFacadeService;
      (window as any).cameraControlsService =
        this.sceneFacadeService.cameraControls;
      (window as any).objectSelectionService =
        this.sceneFacadeService.objectSelection;

      (window as any).testingServicesReady = true;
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

  private animate(): void {
    requestAnimationFrame(() => this.animate());
    this.sceneFacadeService.render();
  }

  onUserSelectedObject(canonicalId: string | null): void {
    if (canonicalId && this.modeManagerService.isMode(Mode.EDIT)) {
      this.modeManagerService.notifyEnterObject(canonicalId);
    } else {
      this.modeManagerService.notifyExitObject();
    }
  }

  private showEditOverlay(show: boolean): void {
    // implement UI changes: toggle CSS classes, enable vertex handle render pass, etc.
    // keep this fast and use the ModeManager for state. Example:
    // this.editOverlay.visible = show;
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

  ngOnDestroy(): void {
    this.subs.forEach((s) => s.unsubscribe());
    this.sceneFacadeService.sceneCore.dispose();
  }
}
