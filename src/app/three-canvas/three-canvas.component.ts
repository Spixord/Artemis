import {
  AfterViewInit,
  Component,
  ElementRef,
  OnDestroy,
  OnInit,
  ViewChild,
} from '@angular/core';
import { ThreeSceneService } from '../services/three-scene.service';
import { Subscription } from 'rxjs';
import { GizmoComponent } from '../components/gizmo/gizmo.component';

@Component({
  selector: 'app-three-canvas',
  templateUrl: './three-canvas.component.html',
  styleUrls: ['./three-canvas.component.css'],
  imports: [GizmoComponent],
})
export class ThreeCanvasComponent implements OnInit, AfterViewInit, OnDestroy {
  @ViewChild('canvasContainer', { static: true }) canvasContainer!: ElementRef;
  @ViewChild('gizmoRef') gizmoRef: GizmoComponent | undefined; // Reference to the gizmo component

  private cameraSubscription: Subscription | null = null;

  constructor(private sceneService: ThreeSceneService) {}

  ngOnInit(): void {}

  ngAfterViewInit(): void {
    this.sceneService.initScene(this.canvasContainer.nativeElement);

    // Subscribe to camera changes to update the gizmo
    this.cameraSubscription = this.sceneService.cameraChanged.subscribe(() => {
      if (this.gizmoRef) {
        this.gizmoRef.updateFromMainCanvas();
      }
    });

    // Delay to ensure gizmoRef is available
    setTimeout(() => {
      if (this.gizmoRef) {
        console.log('Gizmo reference is available');
      }
    }, 500);
  }

  ngOnDestroy(): void {
    // Clean up subscription to prevent memory leaks
    if (this.cameraSubscription) {
      this.cameraSubscription.unsubscribe();
      this.cameraSubscription = null;
    }
  }

  // Method called when gizmo emits a change event
  onGizmoChanged(axis: string): void {
    console.log('Gizmo changed axis:', axis);

    // If an axis was selected (not just drag), align the camera with that axis
    if (axis && this.gizmoRef) {
      // Use the gizmo's method to align the camera
      this.gizmoRef.alignCameraWithAxis(axis);

      // Ensure controls are updated
      const controls = this.sceneService.getControls();
      if (controls) {
        controls.update();
      }
    }
  }
}
