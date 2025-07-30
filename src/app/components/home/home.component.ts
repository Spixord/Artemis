import {
  Component,
  ElementRef,
  inject,
  OnInit,
  ViewChild,
} from '@angular/core';
import { ThreeCanvasComponent } from '../../three-canvas/three-canvas.component';
import { ModelUploaderComponent } from '../model-uploader/model-uploader.component';
import { SceneOutlinerComponent } from '../scene-outliner/scene-outliner.component';
import { SearchBarComponent } from '../search-bar/search-bar.component';
import { VisibilityService } from '../../services/visibility-service';
import { NgClass } from '@angular/common';
import gsap from 'gsap';
import { ModelStorageService } from '../../services/model-storage.service';
import { ToolShelfComponent } from '../tool-shelf/tool-shelf.component';
import { MaterialPropertiesComponent } from '../material-properties/material-properties.component';

@Component({
  selector: 'app-home',
  imports: [
    ThreeCanvasComponent,
    ModelUploaderComponent,
    SceneOutlinerComponent,
    SearchBarComponent,
    NgClass,
    ToolShelfComponent,
    MaterialPropertiesComponent,
  ],
  templateUrl: './home.component.html',
})
export class HomeComponent implements OnInit {
  @ViewChild('leftTargetDiv') leftTargetDiv!: ElementRef;
  @ViewChild('leftContents') leftContents!: ElementRef;
  @ViewChild('rightTargetDiv') rightTargetDiv!: ElementRef;
  @ViewChild('rightContents') rightContents!: ElementRef;
  sideBar = {
    left: 'leftSideBar',
    right: 'rightSideBar',
  };
  visibilityService = new VisibilityService();
  modelStorageService = inject(ModelStorageService);

  ngOnInit() {
    this.registerVisibility();
    this.modelStorageService.loadSavedModels();
  }

  registerVisibility(): void {
    this.visibilityService.register(this.sideBar.left);
    this.visibilityService.register(this.sideBar.right);
  }

  toggleSideBar(type: string): void {
    const toggle = !this.visibilityService.isVisible(type);
    const target =
      type === this.sideBar.left
        ? this.leftTargetDiv.nativeElement
        : this.rightTargetDiv.nativeElement;
    const content =
      type === this.sideBar.left
        ? this.leftContents.nativeElement
        : this.rightContents.nativeElement;
    const SideBar = gsap.timeline();

    const targetConfig = {
      width: toggle ? '350px' : '0px',
    };

    const contentConfig = {
      opacity: toggle ? 1 : 0,
    };

    // Clear the timeline to avoid overlapping animations
    SideBar.clear();

    // First, expand width, then toggle visibility, then fade in content
    SideBar.to(toggle ? target : content, toggle ? targetConfig : contentConfig)
      .add(() => {
        type === this.sideBar.left
          ? this.visibilityService.toggle(this.sideBar.left)
          : this.visibilityService.toggle(this.sideBar.right);
      }) // Toggle only after width animation completes
      .to(toggle ? content : target, toggle ? contentConfig : targetConfig);
  }
}
