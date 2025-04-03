import {
  Component,
  ElementRef,
  inject,
  OnInit,
  ViewChild,
} from '@angular/core';
import { ThreeCanvasComponent } from '../../three-canvas/three-canvas.component';
import { ObjUploaderComponent } from '../obj-uploader/obj-uploader.component';
import { SceneOutlinerComponent } from '../scene-outliner/scene-outliner.component';
import { SearchBarComponent } from '../search-bar/search-bar.component';
import { VisibilityService } from '../../services/visibility-service';
import { NgClass } from '@angular/common';
import gsap from 'gsap';
import { ModelStorageService } from '../../services/model-storage.service';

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
  @ViewChild('targetDiv') targetDiv!: ElementRef;
  @ViewChild('content') contents!: ElementRef;
  visibilityService = new VisibilityService();
  modelStorageService = inject(ModelStorageService);

  ngOnInit() {
    this.registerVisibility();
    this.modelStorageService.loadSavedModels();
  }

  registerVisibility(): void {
    this.visibilityService.register('leftSideBar');
    this.visibilityService.register('rightSideBar');
  }

  toggleLeftBar(
    toggle: boolean = !this.visibilityService.isVisible('leftSideBar'),
  ): void {
    const target = this.targetDiv.nativeElement;
    const content = this.contents.nativeElement;
    const tlLeftSideBar = gsap.timeline();
    let targetConfig;
    let contentConfig;
    if (toggle) {
      targetConfig = {
        duration: 0.5,
        width: '350px',
        ease: 'power2.out',
        backgroundColor: 'rgba(0, 0, 0, 0.1)', // Equivalent to bg-black/10
        backdropFilter: 'blur(2px)', // Equivalent to backdrop-blur-xs
      };

      contentConfig = {
        duration: 0.5, // Ensure content fades in smoothly
        opacity: 1,
        ease: 'power2.out',
      };

      // Clear the timeline to avoid overlapping animations
      tlLeftSideBar.clear();

      // First, expand width, then toggle visibility, then fade in content
      tlLeftSideBar
        .to(target, targetConfig)
        .add(() => this.visibilityService.toggle('leftSideBar')) // Toggle only after width animation completes
        .to(content, contentConfig);
    } else {
      targetConfig = {
        duration: 0.5,
        width: '0px',
        ease: 'power2.out',
        backgroundColor: 'transparent', // Equivalent to bg-black/10
        backdropFilter: 'none', // Equivalent to backdrop-blur-xs
      };

      contentConfig = {
        opacity: 0,
        duration: 0.5, // Ensure content fades in smoothly
        ease: 'power2.out',
      };

      // Clear the timeline to avoid overlapping animations
      tlLeftSideBar.clear();

      // First, expand width, then toggle visibility, then fade in content
      tlLeftSideBar
        .to(content, contentConfig)
        .add(() => this.visibilityService.toggle('leftSideBar')) // Toggle only after width animation completes
        .to(target, targetConfig);
    }
  }
}
