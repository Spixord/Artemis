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
// import { GizmoComponent } from '../components/gizmo/gizmo.component';

@Component({
  selector: 'app-three-canvas',
  templateUrl: './three-canvas.component.html',
  styleUrls: ['./three-canvas.component.css'],
})
export class ThreeCanvasComponent implements OnInit, AfterViewInit, OnDestroy {
  @ViewChild('canvasContainer', { static: true }) canvasContainer!: ElementRef;


  constructor(private sceneService: ThreeSceneService) {}

  ngOnInit(): void {}

  ngAfterViewInit(): void {
    this.sceneService.initScene(this.canvasContainer.nativeElement);



    // Delay to ensure gizmoRef is available

  }

  ngOnDestroy(): void {
    // Clean up subscription to prevent memory leaks

  }


}
