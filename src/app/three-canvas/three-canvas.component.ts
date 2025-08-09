import {
  AfterViewInit,
  Component,
  ElementRef,
  HostListener, Input,
  OnDestroy,
  ViewChild,
} from '@angular/core';
import { Subscription } from 'rxjs';

import { SceneFacadeService } from '../services/scene-facade.service';
import { SceneCoreService } from '../services/scene-core.service';

@Component({
  selector: 'app-three-canvas',
  templateUrl: './three-canvas.component.html',
})
export class ThreeCanvasComponent implements AfterViewInit, OnDestroy {
  @ViewChild('canvasContainer', { static: true })
  canvasContainer!: ElementRef<HTMLDivElement>;

  @Input() previewMode: boolean = false; // Add this input

  private subs: Subscription[] = [];

  constructor(
    private sceneFacade: SceneFacadeService,
    private sceneCore: SceneCoreService
  ) {}

  ngAfterViewInit(): void {
    const container = this.canvasContainer.nativeElement;
    this.sceneFacade.initializeAll(container, this.previewMode);

    this.subs.push(
      this.sceneFacade.objectSelected.subscribe((sel) => {
        this.sceneFacade.outlineEffect.setSelectedObjects(
          sel ? [sel] : []
        );
      })
    );

    this.animate();
  }

  private animate(): void {
    requestAnimationFrame(() => this.animate());
    this.sceneFacade.render();
  }

  @HostListener('window:resize')
  onWindowResize(): void {
    const c = this.canvasContainer.nativeElement;
    const w = c.clientWidth;
    const h = c.clientHeight;

    this.sceneCore.renderer.setSize(w, h);
    this.sceneCore.camera.aspect = w / h;
    this.sceneCore.camera.updateProjectionMatrix();

    this.sceneFacade.outlineEffect.onWindowResize(w, h);
  }

  ngOnDestroy(): void {
    this.subs.forEach((s) => s.unsubscribe());
    this.sceneCore.dispose();
  }
}
