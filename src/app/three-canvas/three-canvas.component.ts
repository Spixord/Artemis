import {
  AfterViewInit,
  Component,
  ElementRef,
  inject,
  OnDestroy,
  OnInit,
  ViewChild,
} from '@angular/core';
import { SceneFacadeService } from '../services/scene-facade.service';
import { Subscription } from 'rxjs';
import { SceneCoreService } from '../services/scene-core.service';

@Component({
  selector: 'app-three-canvas',
  templateUrl: './three-canvas.component.html',
})
export class ThreeCanvasComponent implements OnInit, AfterViewInit, OnDestroy {
  @ViewChild('canvasContainer', { static: true }) canvasContainer!: ElementRef;
  private subscriptions: Subscription[] = [];
  private sceneFacadeService = inject(SceneFacadeService);
  private sceneCoreService = inject(SceneCoreService);

  ngOnInit(): void {}

  ngAfterViewInit(): void {
    // Initialize the 3D scene
    this.sceneFacadeService.initializeAll(this.canvasContainer.nativeElement);

    // Subscribe to scene events if needed
    this.subscriptions.push(
      this.sceneFacadeService.objectSelected.subscribe((obj) => {
        console.log('Object selected:', obj ? obj.name : 'None');
      }),
    );
  }

  ngOnDestroy(): void {
    // Clean up subscriptions
    this.subscriptions.forEach((sub) => sub.unsubscribe());

    // Dispose of Three.js resources
    this.sceneCoreService.dispose();
  }
}
