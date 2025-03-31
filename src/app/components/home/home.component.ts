import { Component } from '@angular/core';
import { ThreeCanvasComponent } from '../../three-canvas/three-canvas.component';
import { ObjUploaderComponent } from '../obj-uploader/obj-uploader.component';
import { SceneOutlinerComponent } from '../scene-outliner/scene-outliner.component';
import { SearchBarComponent } from '../search-bar/search-bar.component';

@Component({
  selector: 'app-home',
  imports: [
    ThreeCanvasComponent,
    ObjUploaderComponent,
    SceneOutlinerComponent,
    SearchBarComponent,
  ],
  templateUrl: './home.component.html',
  styleUrl: './home.component.css',
})
export class HomeComponent {}
