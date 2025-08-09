import {
  AfterViewInit,
  Component,
  ElementRef,
  HostListener, 
  Input,
  inject,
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
  private sceneFacadeService = inject(SceneFacadeService);
  private sceneCoreService = inject(SceneCoreService);

  ngAfterViewInit(): void {
    this.sceneFacadeService.initializeAll(this.canvasContainer.nativeElement, this.previewMode);

    this.subs.push(
      this.sceneFacadeService.getSelectedObject$.subscribe((sel) => {
        this.sceneFacadeService.outlineEffect.setSelectedObjects(
          sel ? [sel] : [],
        );
      }),
    );

    this.animate();
  }

  private animate(): void {
    requestAnimationFrame(() => this.animate());
    this.sceneFacadeService.render();
  }

  @HostListener('window:resize')
  onWindowResize(): void {
    const c = this.canvasContainer.nativeElement;
    const w = c.clientWidth;
    const h = c.clientHeight;

    this.sceneCoreService.renderer.setSize(w, h);
    this.sceneCoreService.camera.aspect = w / h;
    this.sceneCoreService.camera.updateProjectionMatrix();

    this.sceneFacadeService.outlineEffect.onWindowResize(w, h);
  }

  ngOnDestroy(): void {
    this.subs.forEach((s) => s.unsubscribe());
    this.sceneCoreService.dispose();
  }
}
