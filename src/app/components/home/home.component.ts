import { Component, ElementRef, OnInit, ViewChild } from '@angular/core';
import { ThreeCanvasComponent } from '@three-canvas/three-canvas.component';
import { SceneOutlinerComponent } from '../scene-outliner/scene-outliner.component';
import { SearchBarComponent } from '../search-bar/search-bar.component';
import { VisibilityService } from '@services/visibility-service';
import { NgClass } from '@angular/common';
import gsap from 'gsap';
import { ToolShelfComponent } from '../tool-shelf/tool-shelf.component';
import { MaterialPropertiesComponent } from '../material-properties/material-properties.component';
import { MenubarComponent } from '../menubar/menubar.component';
import { StatusbarComponent } from '@components/statusbar/statusbar.component';
import { ActivatedRoute } from '@angular/router';
import { SceneFacadeService } from '@services/scene-facade.service';
import { filter, firstValueFrom } from 'rxjs';

@Component({
  selector: 'app-home',
  imports: [
    ThreeCanvasComponent,
    SceneOutlinerComponent,
    SearchBarComponent,
    NgClass,
    ToolShelfComponent,
    MaterialPropertiesComponent,
    MenubarComponent,
    StatusbarComponent,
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

  constructor(
    private route: ActivatedRoute,
    private sceneFacade: SceneFacadeService,
  ) {}

  private readonly tweenDuration = 0.15;

  async ngOnInit() {
    this.registerVisibility();

    const sceneId = this.route.snapshot.paramMap.get('id');
    if (!sceneId) return;

    // wait until canvas & services initialize
    await firstValueFrom(
      this.sceneFacade.sceneReady$.pipe(filter((v) => v === true)),
    );

    const head = await this.sceneFacade.getRemoteHead(sceneId);
    if (!head) {
      // create initial commit using existing server record
      await this.sceneFacade.createAndPersistEmptyScene({
        sceneId,
        name: 'Untitled Scene',
      });
    } else {
      // load existing snapshot onto the canvas
      await this.sceneFacade.loadScene(sceneId);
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
}
