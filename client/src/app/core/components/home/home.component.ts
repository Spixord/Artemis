import { ChangeDetectionStrategy, Component, HostListener, inject, OnInit, viewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MenubarComponent } from '../menubar/menubar.component';
import { StatusbarComponent } from '@core/components/statusbar/statusbar.component';
import { ActivatedRoute } from '@angular/router';
import { SceneFacadeService } from '@services/scene/scene-facade.service';
import { DragDropModule } from '@angular/cdk/drag-drop';
import { ThreeCanvasComponent } from '@components/three-canvas/three-canvas.component';
import { filter, firstValueFrom } from 'rxjs';
import { WorkspaceInitializationService } from '@core/workspace/services/workspace-initialization.service';
import { ShaderNodeEditorComponent } from '@core/domains/materialx/components/materialx-node-editor/shader-node-editor.component';
import { LayoutService } from '@services/core/layout.service';
import { SceneLoadStateService } from '@services/scene/scene-load-state.service';

@Component({
    changeDetection: ChangeDetectionStrategy.OnPush,
    selector: 'artemis-home',
    templateUrl: './home.component.html',
    standalone: true,
    imports: [CommonModule, MenubarComponent, StatusbarComponent, DragDropModule, StatusbarComponent],
})
export class HomeComponent implements OnInit {
    readonly threeCanvas = viewChild<ThreeCanvasComponent>(ThreeCanvasComponent);
    readonly nodeEditor = viewChild<ShaderNodeEditorComponent>(ShaderNodeEditorComponent);

    readonly layoutService = inject(LayoutService);
    private readonly sceneFacadeService = inject(SceneFacadeService);
    private readonly workspaceInitializationService = inject(WorkspaceInitializationService);
    readonly sceneLoadStateService = inject(SceneLoadStateService);
    private readonly route = inject(ActivatedRoute);

    async ngOnInit(): Promise<void> {
        this.layoutService.setConfiguration('editor');
        this.workspaceInitializationService.initializeDefaultWorkspaces();
        this.workspaceInitializationService.setDefaultActiveWorkspaces();
        await this.initializeScene();
    }

    private async initializeScene(): Promise<void> {
        const sceneId = this.route.snapshot.paramMap.get('id');
        if (!sceneId) {
            return;
        }

        this.sceneLoadStateService.begin();

        try {
            this.sceneLoadStateService.step('Starting renderer', 10);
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
        } finally {
            this.sceneLoadStateService.end();
        }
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
