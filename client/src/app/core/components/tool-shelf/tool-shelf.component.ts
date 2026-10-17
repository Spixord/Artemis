import { ChangeDetectionStrategy, Component, DestroyRef, inject, OnDestroy, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
    lucideBox,
    lucideChevronUp,
    lucideCornerDownRight,
    lucideMousePointer2,
    lucideMove,
    lucideRotateCw,
    lucideScale3d,
    lucideScissors,
    lucideSlice,
    lucideSquareDashed,
    lucideSquareDashedBottom,
} from '@ng-icons/lucide';

import { ToolRegistryService } from '@core/tools/services/tool-registry.service';
import { Tool } from '@core/tools/models/tool.model';
import { ALL_MODE_TOOLS } from '@core/tools/configs';
import { ObjectSelectionService, TransformMode } from '@services/selection/object-selection.service';
import { SceneFacadeService } from '@services/scene/scene-facade.service';
import { CdkConnectedOverlay, CdkOverlayOrigin, ConnectedPosition } from '@angular/cdk/overlay';
import { Operation } from '@core/tools/types/operation.types';
import { ToolOperationSessionService } from '@core/tools/services/tool-operation-session.service';
import { ArtemisButtonComponent } from '@shared/components/button';

@Component({
    selector: 'artemis-tool-shelf',
    standalone: true,
    imports: [CommonModule, NgIcon, CdkOverlayOrigin, CdkConnectedOverlay, ArtemisButtonComponent],
    providers: [
        provideIcons({
            lucideMousePointer2,
            lucideMove,
            lucideRotateCw,
            lucideScale3d,
            lucideBox,
            lucideChevronUp,
            lucideSquareDashed,
            lucideSquareDashedBottom,
            lucideCornerDownRight,
            lucideSlice,
            lucideScissors,
        }),
    ],
    templateUrl: './tool-shelf.component.html',
    styleUrls: ['./tool-shelf.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ToolShelfComponent implements OnInit, OnDestroy {
    private readonly toolRegistryService = inject(ToolRegistryService);
    private readonly objectSelectionService = inject(ObjectSelectionService);
    private readonly sceneFacadeService = inject(SceneFacadeService);
    private readonly operationSessionService = inject(ToolOperationSessionService);
    private readonly destroyRef = inject(DestroyRef);

    protected readonly tools = signal<Tool[]>([]);
    protected readonly activeMode = signal<string>('cursor');
    protected readonly openFlyout = signal<string | null>(null);

    protected readonly childFlyoutPositions: ConnectedPosition[] = [
        {
            originX: 'center',
            originY: 'top',
            overlayX: 'center',
            overlayY: 'bottom',
            offsetY: -8,
        },
        {
            originX: 'center',
            originY: 'bottom',
            overlayX: 'center',
            overlayY: 'top',
            offsetY: 8,
        },
    ];

    private readonly lastSelectedChild = new Map<string, string>();
    private longPressTimer: ReturnType<typeof setTimeout> | null = null;
    private longPressTriggered = false;
    private suppressNextClick = false;
    private pointerStartX = 0;
    private pointerStartY = 0;

    private readonly LONG_PRESS_MS = 250;
    private readonly MOVE_TOLERANCE_PX = 8;

    ngOnInit(): void {
        this.toolRegistryService.registerMultipleModeTools(ALL_MODE_TOOLS);
        this.registerToolActions();

        this.toolRegistryService.activeTools$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((tools) => {
            this.tools.set(tools);
        });

        this.operationSessionService.completed$
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(({ operationId }) => {
                const handler = this.operationSessionService.getHandler(operationId);
                if (handler?.rearmOnComplete && this.activeMode() === handler.id) {
                    this.operationSessionService.arm(operationId);
                }
            });
    }

    private registerToolActions(): void {
        this.toolRegistryService.registerToolActions({
            cursor: () => this.setTransformMode('cursor'),
            'box-select': () => this.activateBoxSelect(),
            translate: () => this.setTransformMode('translate'),
            rotate: () => this.setTransformMode('rotate'),
            scale: () => this.setTransformMode('scale'),

            extrude: () => this.activateEditModeTool(Operation.EXTRUDE),
            'loop-cut': () => console.log('Loop cut tool - TODO'),
            knife: () => console.log('Knife tool - TODO'),
        });
    }

    private activateEditModeTool(operation: Operation): void {
        this.activeMode.set(operation);
        this.operationSessionService.arm(operation);
        void this.sceneFacadeService.render();
    }

    protected async onToolClick(event: MouseEvent, tool: Tool): Promise<void> {
        if (this.suppressNextClick) {
            this.suppressNextClick = false;
            event.preventDefault();
            event.stopPropagation();
            return;
        }

        const targetId = this.lastSelectedChild.get(tool.id) ?? tool.id;
        await this.toolRegistryService.executeTool(targetId);

        const allTools = this.tools();
        const resolved = allTools.flatMap((t) => [t, ...(t.children ?? [])]).find((t) => t.id === targetId);
        if (resolved) {
            this.activeMode.set(resolved.mode);
        }
    }

    private setTransformMode(mode: TransformMode): void {
        this.operationSessionService.cancelActive();
        this.activeMode.set(mode);
        this.objectSelectionService.setTransformMode(mode);
        void this.sceneFacadeService.render();
    }

    protected isToolActive(tool: Tool): boolean {
        const active = this.activeMode();
        return active === tool.mode || (tool.children?.some((c) => c.mode === active) ?? false);
    }

    protected getEffectiveIcon(tool: Tool): string {
        const active = this.activeMode();
        const activeChild = tool.children?.find((c) => c.mode === active);
        return activeChild?.iconName ?? tool.iconName;
    }

    protected getFlyoutTools(tool: Tool): Tool[] {
        return [tool, ...(tool.children ?? [])];
    }

    protected onToolPointerDown(event: PointerEvent, tool: Tool): void {
        if (!tool.children?.length) {
            return;
        }
        if (event.button !== 0 && event.pointerType === 'mouse') {
            return;
        }

        this.cancelLongPress();
        this.pointerStartX = event.clientX;
        this.pointerStartY = event.clientY;
        this.longPressTriggered = false;

        (event.currentTarget as HTMLElement)?.setPointerCapture(event.pointerId);

        this.longPressTimer = setTimeout(() => {
            this.longPressTriggered = true;
            this.openFlyout.set(tool.id);
        }, this.LONG_PRESS_MS);
    }

    protected onToolPointerMove(event: PointerEvent, tool: Tool): void {
        if (!tool.children?.length || this.longPressTimer === null || this.longPressTriggered) {
            return;
        }

        const dx = Math.abs(event.clientX - this.pointerStartX);
        const dy = Math.abs(event.clientY - this.pointerStartY);
        if (dx > this.MOVE_TOLERANCE_PX || dy > this.MOVE_TOLERANCE_PX) {
            this.cancelLongPress();
        }
    }

    protected onToolPointerUp(event: PointerEvent): void {
        (event.currentTarget as HTMLElement)?.releasePointerCapture(event.pointerId);
        if (this.longPressTriggered) {
            this.suppressNextClick = true;
        }
        this.cancelLongPress();
    }

    protected onToolPointerCancel(event: PointerEvent): void {
        (event.currentTarget as HTMLElement)?.releasePointerCapture(event.pointerId);
        this.cancelLongPress();
        this.closeFlyout();
    }

    protected onFlyoutKeydown(event: KeyboardEvent): void {
        if (event.key === 'Escape') {
            event.preventDefault();
            this.closeFlyout();
        }
    }

    protected onChildClick(parent: Tool, child: Tool, event: MouseEvent): void {
        event.preventDefault();
        event.stopPropagation();
        this.lastSelectedChild.set(parent.id, child.id);
        this.activeMode.set(child.mode);
        void this.toolRegistryService.executeTool(child.id);
        this.closeFlyout();
    }

    protected closeFlyout(): void {
        this.openFlyout.set(null);
        this.cancelLongPress();
    }

    private cancelLongPress(): void {
        if (this.longPressTimer !== null) {
            clearTimeout(this.longPressTimer);
            this.longPressTimer = null;
        }
        this.longPressTriggered = false;
    }

    private setBoxSelectMode(): void {
        this.activeMode.set('box-select');
    }

    private activateBoxSelect(): void {
        this.activeMode.set('box-select');
        this.operationSessionService.arm(Operation.BOX_SELECT);
        void this.sceneFacadeService.render();
    }

    ngOnDestroy(): void {
        this.cancelLongPress();
        this.operationSessionService.cancelActive();
    }
}
