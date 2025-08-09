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
import { SceneFacadeService } from '../../services/scene-facade.service';
import { ToolShelfComponent } from '../tool-shelf/tool-shelf.component';
import { ActivatedRoute } from '@angular/router';

@Component({
  selector: 'app-preview',
  imports: [
    ThreeCanvasComponent,
    SceneOutlinerComponent,
    SearchBarComponent,
    NgClass,
  ],
  templateUrl: './preview.component.html',
})
export class PreviewComponent implements OnInit {
  @ViewChild('leftTargetDiv') leftTargetDiv!: ElementRef;
  @ViewChild('leftContents') leftContents!: ElementRef;
  @ViewChild('rightTargetDiv') rightTargetDiv!: ElementRef;
  @ViewChild('rightContents') rightContents!: ElementRef;

  private route = inject(ActivatedRoute);

  sideBar = {
    left: 'leftSideBar',
    right: 'rightSideBar',
  };

  visibilityService = new VisibilityService();
  modelStorageService = inject(ModelStorageService);
  sceneFacade = new SceneFacadeService();

  // Add loading state
  isLoading = true;
  modelUrl: string | null = null;
  error: string | null = null;

  ngOnInit() {
    this.registerVisibility();
    this.modelStorageService.loadSavedModels();

    // Get model URL from query parameters
    this.route.queryParams.subscribe(params => {
      const modelUrl = params['modelUrl'];

      if (modelUrl) {
        this.modelUrl = decodeURIComponent(modelUrl);
        this.loadModel(this.modelUrl);
      } else {
        this.error = 'No model URL provided';
        this.isLoading = false;
      }
    });

    // Listen for postMessage from parent window (marketplace)
    window.addEventListener('message', (event) => {
      // Add origin check for security
      // if (event.origin !== 'http://localhost:5173') return; // Update with your marketplace URL

      if (event.data.type === 'LOAD_MODEL' && event.data.modelUrl) {
        this.modelUrl = event.data.modelUrl;
        if (this.modelUrl) {
    this.loadModel(this.modelUrl);
  }
      }
    });
  }

  private loadModel(url: string): void {
    this.isLoading = true;
    this.error = null;

    try {


      // Load the new model
      this.modelStorageService.fetchAndLoadModel(url).then(() => {
        this.isLoading = false;
        // Send confirmation back to parent
        window.parent.postMessage({
          type: 'MODEL_LOADED',
          modelUrl: url
        }, '*');
      }).catch((error) => {
        this.error = 'Failed to load model: ' + error.message;
        this.isLoading = false;
        window.parent.postMessage({
          type: 'MODEL_ERROR',
          error: error.message
        }, '*');
      });
    } catch (error) {
      this.error = 'Failed to load model: ' + (error as Error).message;
      this.isLoading = false;
    }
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

    SideBar.clear();
    SideBar.to(toggle ? target : content, toggle ? targetConfig : contentConfig)
      .add(() => {
        type === this.sideBar.left
          ? this.visibilityService.toggle(this.sideBar.left)
          : this.visibilityService.toggle(this.sideBar.right);
      })
      .to(toggle ? content : target, toggle ? contentConfig : targetConfig);
  }
}
