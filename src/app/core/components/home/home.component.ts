import {
  Component,
  ElementRef,
  HostListener,
  inject,
  OnInit,
  ViewChild,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { VisibilityService } from '@services/visibility-service';
import gsap from 'gsap';
import { MenubarComponent } from '../menubar/menubar.component';
import { StatusbarComponent } from '@core/components/statusbar/statusbar.component';
import { ActivatedRoute } from '@angular/router';
import { SceneFacadeService } from '@services/scene/scene-facade.service';
import { DragDropModule } from '@angular/cdk/drag-drop';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideChevronLeft,
  lucideChevronRight,
  lucideLibrary,
  lucideListTree,
  lucideMonitor,
  lucideNetwork,
} from '@ng-icons/lucide';
import { LayoutService } from '@services/core/layout.service';
import { WorkspaceContainerComponent } from '@core/workspace/components/workspace-container/workspace-container.component';
import { ThreeCanvasComponent } from '@features/three-canvas/three-canvas.component';
import { filter, firstValueFrom } from 'rxjs';
import { WorkspaceInitializationService } from '@core/workspace/services/workspace-initialization.service';
import {
  ShaderNodeEditorComponent
} from "@core/domains/materialx/components/materialx-node-editor/shader-node-editor.component";

@Component({
  selector: 'app-home',
  templateUrl: './home.component.html',
  standalone: true,
  imports: [
    CommonModule,
    MenubarComponent,
    StatusbarComponent,
    DragDropModule,
    NgIcon,
    WorkspaceContainerComponent,
  ],
  viewProviders: [
    provideIcons({
      lucideChevronLeft,
      lucideChevronRight,
      lucideMonitor,
      lucideLibrary,
      lucideListTree,
      lucideNetwork,
    }),
  ],
})
export class HomeComponent implements OnInit {
  @ViewChild('leftTargetDiv') leftTargetDiv!: ElementRef;
  @ViewChild('leftContents') leftContents!: ElementRef;
  @ViewChild('rightTargetDiv') rightTargetDiv!: ElementRef;
  @ViewChild('rightContents') rightContents!: ElementRef;
  @ViewChild(ThreeCanvasComponent) threeCanvas!: ThreeCanvasComponent;
  @ViewChild(ShaderNodeEditorComponent) nodeEditor!: ShaderNodeEditorComponent;

  nodeEditorWidthPercent = 65;
  private isResizing = false;
  private startX = 0;
  private startWidthPercent = 0;

  public readonly RIGHT_SIDEBAR_PX = 350;
  public readonly LEFT_SIDEBAR_PX = 280;

  private readonly visibilityService = inject(VisibilityService);
  private readonly sceneFacadeService = inject(SceneFacadeService);
  private readonly layoutService = inject(LayoutService);
  private readonly workspaceInitializationService = inject(
    WorkspaceInitializationService,
  );
  private readonly route = inject(ActivatedRoute);

  private readonly tweenDuration = 0.15;

  async ngOnInit(): Promise<void> {
    this.registerVisibility();
    this.setupSubscriptions();
    this.workspaceInitializationService.initializeDefaultWorkspaces();
    this.workspaceInitializationService.setDefaultActiveWorkspaces();
    await this.initializeScene();
  }

  private async initializeScene(): Promise<void> {
    // Initialize right sidebar
    if (!this.visibilityService.isVisible(this.sideBar.right)) {
      this.visibilityService.toggle(this.sideBar.right);
    }
    this.layoutService.setRightSidebarWidth(this.RIGHT_SIDEBAR_PX);

    setTimeout(() => {
      if (
        this.rightTargetDiv?.nativeElement &&
        this.rightContents?.nativeElement
      ) {
        gsap.set(this.rightTargetDiv.nativeElement, {
          width: `${this.RIGHT_SIDEBAR_PX}px`,
        });
        gsap.set(this.rightContents.nativeElement, { opacity: 1 });
      }
    }, 0);

    // Scene loading logic
    const sceneId = this.route.snapshot.paramMap.get('id');
    if (!sceneId) return;

    // Wait until canvas & services initialize
    await firstValueFrom(
      this.sceneFacadeService.sceneReady$.pipe(filter((v) => v === true)),
    );

    const head = await this.sceneFacadeService.getRemoteHead(sceneId);
    if (!head) {
      await this.sceneFacadeService.createAndPersistEmptyScene({
        sceneId,
        name: 'Untitled Scene',
      });
    } else {
      await this.sceneFacadeService.loadScene(sceneId);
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

  private resizeBezier(): void {
    if (this.visibilityService.isVisible(this.getNodeEditor.editor)) {
      setTimeout(() => {
        this.nodeEditor?.updateConnectionPaths();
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

  registerVisibility(): void {
    this.visibilityService.register(this.sideBar.left);
    this.visibilityService.register(this.sideBar.right);
  }

  public get sideBar() {
    return this.visibilityService.visible.sideBar;
  }

  public isVisible$(type: string) {
    return this.visibilityService.visibility$(type);
  }

  public isVisible(type: string): boolean {
    return this.visibilityService.isVisible(type);
  }

  public get getNodeEditor() {
    return this.visibilityService.visible.workspace.nodeEditor;
  }

  toggleSideBar(type: string): void {
    const toggle = !this.visibilityService.isVisible(type);

    if (type === this.sideBar.right)
      this.layoutService.setRightSidebarWidth(
        toggle ? this.RIGHT_SIDEBAR_PX : 0,
      );
    if (type === this.sideBar.left)
      this.layoutService.setLeftSidebarWidth(toggle ? this.LEFT_SIDEBAR_PX : 0);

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
      width: toggle
        ? `${type === this.sideBar.left ? this.LEFT_SIDEBAR_PX : this.RIGHT_SIDEBAR_PX}px`
        : '0px',
    };
    const contentConfig = { opacity: toggle ? 1 : 0 };

    SideBar.clear();
    SideBar.to(toggle ? target : content, toggle ? targetConfig : contentConfig)
      .add(() =>
        type === this.sideBar.left
          ? this.visibilityService.toggle(this.sideBar.left)
          : this.visibilityService.toggle(this.sideBar.right),
      )
      .to(toggle ? content : target, toggle ? contentConfig : targetConfig);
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

    // Trigger resize for canvas and bezier paths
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
