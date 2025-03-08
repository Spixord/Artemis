import { Component } from '@angular/core';
import { ThreeCanvasComponent } from '../../three-canvas/three-canvas.component';
import { ObjUploaderComponent } from '../obj-uploader/obj-uploader.component';
import { GizmoComponent } from '../gizmo/gizmo.component';

@Component({
  selector: 'app-home',
  imports: [ThreeCanvasComponent, ObjUploaderComponent, GizmoComponent],
  templateUrl: './home.component.html',
  styleUrl: './home.component.css',
})
export class HomeComponent {}
