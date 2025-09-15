import { Component, ElementRef, OnInit, ViewChild, HostListener, inject } from '@angular/core';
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
import { TransformControlsComponent } from '@components/transform-controls/transform-controls.component';
import { NodeEditorComponent } from '@app/materialx/components/materialx-node-editor/materialx-node-editor.component';
import { DragDropModule } from '@angular/cdk/drag-drop';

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
    DragDropModule,
  ],
  templateUrl: './home.component.html',
})
export class HomeComponent implements OnInit {
  @ViewChild('leftTargetDiv') leftTargetDiv!: ElementRef;
  @ViewChild('leftContents') leftContents!: ElementRef;
  @ViewChild('rightTargetDiv') rightTargetDiv!: ElementRef;
  @ViewChild('rightContents') rightContents!: ElementRef;
  @ViewChild(ThreeCanvasComponent) threeCanvas!: ThreeCanvasComponent;
  @ViewChild(NodeEditorComponent) nodeEditor!: NodeEditorComponent;

  nodeEditorWidthPercent = 65;
  private isResizing = false;
  private startX = 0;
  private startWidthPercent = 0;
  constructor(
    private route: ActivatedRoute,
    private sceneFacade: SceneFacadeService,
  ) {}

  private readonly tweenDuration = 0.15;
  private readonly visibilityService = inject(VisibilityService);

  async ngOnInit() {
    this.registerVisibility();
    this.setupSubscriptions();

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

  private setupSubscriptions(): void {
    this.isVisible$(this.getNodeEditor.editor).subscribe((): void => {
      this.manageResize();
    });

    this.isVisible$(this.getNodeEditor.dock).subscribe(
      (isDocked: boolean): void => {
        if (isDocked) {
          this.resetTailwindResize();
          this.resetCdkDragPosition();
        }
        this.manageResize();
      },
    );
  }

  private resetCdkDragPosition(): void {
    const dragElements = document.querySelectorAll('[cdkDrag]');
    dragElements.forEach((element) => {
      const htmlElement = element as HTMLElement;

      htmlElement.style.transform = '';
      htmlElement.style.position = '';
      htmlElement.style.left = '';
      htmlElement.style.top = '';
      htmlElement.style.zIndex = '';

      const dragRef = (htmlElement as any)._dragRef;
      if (dragRef) {
        dragRef.reset();
        dragRef._initialTransform = '';
        dragRef._pickupPositionInElement = { x: 0, y: 0 };
        dragRef._pickupPositionOnPage = { x: 0, y: 0 };
        dragRef._activeTransform = { x: 0, y: 0 };

        dragRef.disabled = true;
        setTimeout(() => {
          if (dragRef) {
            dragRef.disabled = false;
          }
        }, 0);
      }
    });
  }

  private resetTailwindResize(): void {
    const nodeEditorElement = document.querySelector(
      '[cdkDrag]',
    ) as HTMLElement;
    if (nodeEditorElement) {
      nodeEditorElement.style.width = '';
      nodeEditorElement.style.height = '';
    }
  }

  registerVisibility(): void {
    this.visibilityService.register(this.sideBar.left);
    this.visibilityService.register(this.sideBar.right);
  }

  private resizeBezier(): void {
    if (this.visibilityService.isVisible(this.getNodeEditor.editor)) {
      setTimeout(() => {
        this.nodeEditor.updateConnectionPaths();
      }, 10);
    }
  }

  private manageResize(): void {
    requestAnimationFrame(() => {
      if (this.threeCanvas) {
        this.threeCanvas.triggerResize();
      }
      this.resizeBezier();
    });
  }

  public get sideBar() {
    return this.visibilityService.visible.sideBar;
  }

  public get getNodeEditor() {
    return this.visibilityService.visible.workspace.nodeEditor;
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
      })
      .to(toggle ? content : target, toggle ? contentConfig : targetConfig);
  }

  public isVisible$(type: string) {
    return this.visibilityService.visibility$(type);
  }

  @HostListener('document:mousemove', ['$event'])
  onMouseMove(event: MouseEvent): void {
    if (!this.isResizing) return;

    const deltaX = event.clientX - this.startX;
    const viewportWidth = window.innerWidth;
    const deltaPercent = (deltaX / viewportWidth) * 100;
    const newWidthPercent = Math.max(
      5,
      Math.min(95, this.startWidthPercent + deltaPercent),
    );

    this.nodeEditorWidthPercent = newWidthPercent;
    requestAnimationFrame(() => {
      if (this.threeCanvas) {
        this.threeCanvas.triggerResize();
      }
      this.resizeBezier();
    });
  }

  @HostListener('document:mouseup')
  onMouseUp(): void {
    this.isResizing = false;
    document.body.style.cursor = 'default';
    document.body.style.userSelect = 'auto';
  }

  public startResize(event: MouseEvent): void {
    this.isResizing = true;
    this.startX = event.clientX;
    this.startWidthPercent = this.nodeEditorWidthPercent;

    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    event.preventDefault();
  }
}
