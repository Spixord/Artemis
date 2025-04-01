import { Component, OnInit } from '@angular/core';
import { ThreeCanvasComponent } from '../../three-canvas/three-canvas.component';
import { ObjUploaderComponent } from '../obj-uploader/obj-uploader.component';
import { SceneOutlinerComponent } from '../scene-outliner/scene-outliner.component';
import { SearchBarComponent } from '../search-bar/search-bar.component';
import { VisibilityService } from '../../services/visibility-service';
import { NgClass } from '@angular/common';

@Component({
  selector: 'app-home',
  imports: [
    ThreeCanvasComponent,
    ObjUploaderComponent,
    SceneOutlinerComponent,
    SearchBarComponent,
    NgClass,
  ],
  templateUrl: './home.component.html',
})
export class HomeComponent implements OnInit {
  visibilityService = new VisibilityService();

  ngOnInit() {
    this.registerVisibility();
  }

  registerVisibility(): void {
    this.visibilityService.register('leftSideBar');
    this.visibilityService.register('rightSideBar');
  }
}
