import { ChangeDetectionStrategy, Component, HostListener, inject, OnInit, viewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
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
import { WorkspaceContainerComponent } from '@core/workspace/components/workspace-container/workspace-container.component';
import { ThreeCanvasComponent } from '@features/three-canvas/three-canvas.component';
import { filter, firstValueFrom } from 'rxjs';
import { WorkspaceInitializationService } from '@core/workspace/services/workspace-initialization.service';
import { ShaderNodeEditorComponent } from '@core/domains/materialx/components/materialx-node-editor/shader-node-editor.component';
import { LayoutService } from '@services/core/layout.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-home',
  templateUrl: './home.component.html',
  standalone: true,
  imports: [CommonModule, MenubarComponent, StatusbarComponent, DragDropModule],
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
  readonly threeCanvas = viewChild<ThreeCanvasComponent>(ThreeCanvasComponent);
  readonly nodeEditor = viewChild<ShaderNodeEditorComponent>(ShaderNodeEditorComponent);

  readonly layoutService = inject(LayoutService);
  private readonly sceneFacadeService = inject(SceneFacadeService);
  private readonly workspaceInitializationService = inject(WorkspaceInitializationService);
  private readonly route = inject(ActivatedRoute);

  private readonly tweenDuration = 0.15;

  async ngOnInit(): Promise<void> {
    this.workspaceInitializationService.initializeDefaultWorkspaces();
    this.workspaceInitializationService.setDefaultActiveWorkspaces();
    this.layoutService.setConfiguration('editor');
    await this.initializeScene();
  }

  private async initializeScene(): Promise<void> {
    // Scene loading logic
    const sceneId = this.route.snapshot.paramMap.get('id');
    if (!sceneId) {
      return;
    }

    // Wait until canvas & services initialize
    await firstValueFrom(this.sceneFacadeService.sceneReady$.pipe(filter((v) => v)));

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

  toggleSideBar(type: string): void {
    // const toggle = !this.visibilityService.isVisible(type);
    //
    // const SideBar = gsap.timeline({
    //   defaults: { duration: this.tweenDuration },
    // });
    //
    // const contentConfig = { opacity: toggle ? 1 : 0 };
    // SideBar.clear();
    // SideBar.to(toggle ? target : content, toggle ? targetConfig : contentConfig)
    //   .add(() =>
    //     type === this.sideBar.left
    //       ? this.visibilityService.toggle(this.sideBar.left)
    //       : this.visibilityService.toggle(this.sideBar.right),
    //   )
    //   .to(toggle ? content : target, toggle ? contentConfig : targetConfig);
  }

  @HostListener('document:mousemove', ['$event'])
  onMouseMove(event: MouseEvent): void {
    // Trigger resize for canvas and bezier paths
    requestAnimationFrame(() => {
      if (this.threeCanvas) {
        this.threeCanvas()?.triggerResize();
      }
    });
  }

  @HostListener('document:mouseup')
  onMouseUp(): void {
    document.body.style.cursor = 'default';
    document.body.style.userSelect = 'auto';
  }
}
