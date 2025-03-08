import {
  Component,
  ElementRef,
  OnInit,
  AfterViewInit,
  ViewChild,
} from '@angular/core';
import { ThreeSceneService } from '../services/three-scene.service';

@Component({
  selector: 'app-three-canvas',
  templateUrl: './three-canvas.component.html',
  styleUrls: ['./three-canvas.component.css'],
})
export class ThreeCanvasComponent implements OnInit, AfterViewInit {
  @ViewChild('canvasContainer', { static: true }) canvasContainer!: ElementRef;

  constructor(private sceneService: ThreeSceneService) {}

  ngOnInit(): void {}

  ngAfterViewInit(): void {
    this.sceneService.initScene(this.canvasContainer.nativeElement);
  }
}
