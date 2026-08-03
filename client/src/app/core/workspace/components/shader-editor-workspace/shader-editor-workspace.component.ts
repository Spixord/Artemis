import {ChangeDetectionStrategy, Component, inject, input, OnDestroy, OnInit, ViewChild} from '@angular/core';
import {CommonModule} from '@angular/common';
import {BaseWorkspaceComponent} from '@core/workspace/components/base-workspace/base-workspace.component';
import {WorkspaceContainer} from '@core/workspace/models/workspace';
import {MaterialXWasmService} from '@core/domains/materialx/services/materialx-wasm.service';
import {MaterialXShaderService} from '@core/domains/materialx/services/materialx-shader.service';
import {VisibilityService} from '@services/visibility-service';
import {Subject, takeUntil} from 'rxjs';
import {
    ShaderNodeEditorComponent
} from '@core/domains/materialx/components/materialx-node-editor/shader-node-editor.component';
import {MaterialXNodeOperationsService} from '@core/domains/materialx/services/graph/materialx-node-operations.service';

@Component({
    changeDetection: ChangeDetectionStrategy.OnPush,
    selector: 'app-shader-editor-workspace',
    standalone: true,
    imports: [CommonModule, BaseWorkspaceComponent, ShaderNodeEditorComponent],
    templateUrl: './shader-editor-workspace.component.html',
})
export class ShaderEditorWorkspaceComponent implements OnInit, OnDestroy {
    @ViewChild('nodeEditor') nodeEditor!: ShaderNodeEditorComponent;

    isInitialized = false;
    private destroy$ = new Subject<void>();
    private readonly materialXWasmService = inject(MaterialXWasmService);
    private readonly materialXShaderService = inject(MaterialXShaderService);
    private readonly materialXNodeService = inject(MaterialXNodeOperationsService);
    private readonly visibilityService = inject(VisibilityService);
    readonly container = input.required<WorkspaceContainer>();
    readonly active = input<boolean>(false);

    async ngOnInit(): Promise<void> {
        if (!this.materialXWasmService.module) {
            await this.materialXWasmService.initialize();
            await this.materialXShaderService.initDefaultConfig();
        }

        this.materialXNodeService.onWasmReady();
        this.isInitialized = true;

        // Setup subscriptions after initialization
        setTimeout(() => this.setupSubscriptions(), 0);
    }

    private setupSubscriptions(): void {
        // Watch for visibility changes to trigger connection path updates
        this.visibilityService
            .visibility$(this.workspace.nodeEditor.editor)
            .pipe(takeUntil(this.destroy$))
            .subscribe(() => {
                this.triggerConnectionPathUpdate();
            });

        this.visibilityService
            .visibility$(this.workspace.nodeEditor.dock)
            .pipe(takeUntil(this.destroy$))
            .subscribe((isDocked: boolean) => {
                if (isDocked) {
                    this.resetCdkDragPosition();
                }
                this.triggerConnectionPathUpdate();
            });
    }

    private triggerConnectionPathUpdate(): void {}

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

    private get workspace(): any {
        return this.visibilityService.visible.workspace;
    }

    ngOnDestroy(): void {
        this.destroy$.next();
        this.destroy$.complete();
    }
}
