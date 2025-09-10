import {
  Component,
  ElementRef,
  inject,
  OnInit,
  ViewChild,
} from '@angular/core';
import { ThreeCanvasComponent } from '@three-canvas/three-canvas.component';
import { SceneOutlinerComponent } from '@components/scene-outliner/scene-outliner.component';
import { SearchBarComponent } from '@components/search-bar/search-bar.component';
import { VisibilityService } from '@services/visibility-service';
import { AsyncPipe, NgClass } from '@angular/common';
import gsap from 'gsap';
import { ToolShelfComponent } from '@components/tool-shelf/tool-shelf.component';
import { MenubarComponent } from '@components/menubar/menubar.component';
import { StatusbarComponent } from '@components/statusbar/statusbar.component';
import { TransformControlsComponent } from '@components/transform-controls/transform-controls.component';
import { NodeEditorComponent } from '@app/materialx/components/materialx-node-editor/materialx-node-editor.component';
import { MaterialXWasmService } from '@app/materialx/services/materialx-wasm.service';

@Component({
  selector: 'app-home',
  imports: [
    ThreeCanvasComponent,
    SceneOutlinerComponent,
    SearchBarComponent,
    NgClass,
    ToolShelfComponent,
    TransformControlsComponent,
    MenubarComponent,
    StatusbarComponent,
    NodeEditorComponent,
    AsyncPipe,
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

  workspace = {
    nodeEditor: 'nodeEditor',
  };

  private readonly tweenDuration = 0.15;
  private readonly visibilityService = inject(VisibilityService);

  ngOnInit() {
    this.registerVisibility();
  }

  registerVisibility(): void {
    this.visibilityService.register(this.sideBar.left);
    this.visibilityService.register(this.sideBar.right);
    this.visibilityService.register(this.workspace.nodeEditor);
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
    const SideBar = gsap.timeline({
      defaults: { duration: this.tweenDuration },
    });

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
      }) // Toggle only after width animation completes
      .to(toggle ? content : target, toggle ? contentConfig : targetConfig);
  }

  public isVisible$(type: string) {
    return this.visibilityService.visibility$(type);
  }
}
