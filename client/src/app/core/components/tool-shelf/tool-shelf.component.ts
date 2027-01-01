import { ChangeDetectionStrategy, Component, inject, input, OnDestroy, OnInit, signal } from '@angular/core';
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
import { ALL_MODE_TOOLS } from '@core/tools';
import { ObjectSelectionService, TransformMode } from '@services/selection/object-selection.service';
import { SceneFacadeService } from '@services/scene/scene-facade.service';
import { CdkConnectedOverlay, CdkOverlayOrigin, ConnectedPosition } from '@angular/cdk/overlay';
import { ToolOperationSessionService } from '@core/tools/services/tool-operation-session.service';
import { ArtemisButtonComponent } from '@shared/components/button';
import { Operation } from '@core/tools/types/operation.types';
import { ArtemisTooltipDirective } from '@shared/components/tooltip';
import { TOOL_SURFACE } from '@core/tools/types/tool-surface.token';

const FLYOUT_OFFSET = 8 + 1 + 8;

@Component({
    selector: 'artemis-tool-shelf',
    standalone: true,
    imports: [
        CommonModule,
        NgIcon,
        CdkOverlayOrigin,
        CdkConnectedOverlay,
        ArtemisButtonComponent,
        ArtemisTooltipDirective,
    ],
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

    protected readonly tools = this.toolRegistryService.activeTools;
    protected readonly activeMode = this.toolRegistryService.activeToolId;
    protected readonly openFlyout = signal<string | null>(null);

    protected readonly childFlyoutPositions: ConnectedPosition[] = [
        {
            originX: 'center',
            originY: 'top',
            overlayX: 'center',
            overlayY: 'bottom',
            offsetY: -FLYOUT_OFFSET,
        },
        {
            originX: 'center',
            originY: 'bottom',
            overlayX: 'center',
            overlayY: 'top',
            offsetY: FLYOUT_OFFSET,
        },
    ];

    protected readonly sideFlyoutPositions: ConnectedPosition[] = [
        {
            originX: 'end',
            originY: 'bottom',
            overlayX: 'start',
            overlayY: 'center',
            offsetX: FLYOUT_OFFSET,
        },
    ];

    private readonly lastSelectedChild = new Map<string, string>();
    private longPressTimer: ReturnType<typeof setTimeout> | null = null;
    private longPressTriggered = false;
    private suppressNextClick = false;
    private pointerStartX = 0;
    private pointerStartY = 0;

    private readonly surface = inject(TOOL_SURFACE);
    readonly vertical = input(false);

    private readonly LONG_PRESS_MS = 250;
    private readonly MOVE_TOLERANCE_PX = 8;

    ngOnInit(): void {
        this.toolRegistryService.registerMultipleModeTools(ALL_MODE_TOOLS);
        this.toolRegistryService.registerToolActions({
            cursor: () => this.setTransformMode('cursor'),
            'box-select': () => this.activateOperation(Operation.BOX_SELECT),
            translate: () => this.setTransformMode('translate'),
            rotate: () => this.setTransformMode('rotate'),
            scale: () => this.setTransformMode('scale'),
            extrude: () => this.activateOperation(Operation.EXTRUDE),
            'loop-cut': () => console.log('Loop cut tool - TODO'),
            knife: () => console.log('Knife tool - TODO'),
        });
    }

    private activateOperation(operation: Operation): void {
        this.operationSessionService.arm(operation);
        void this.sceneFacadeService.render();
    }

    private setTransformMode(mode: TransformMode): void {
        this.operationSessionService.cancelActive();
        if (this.surface !== 'viewport') {
            return;
        }
        this.objectSelectionService.setTransformMode(mode);
        void this.sceneFacadeService.render();
    }

    protected async onToolClick(event: MouseEvent, tool: Tool): Promise<void> {
        if (this.suppressNextClick) {
            this.suppressNextClick = false;
            event.preventDefault();
            event.stopPropagation();
            return;
        }
        await this.toolRegistryService.executeTool(this.lastSelectedChild.get(tool.id) ?? tool.id);
    }

    protected isToolActive(tool: Tool): boolean {
        const active = this.activeMode();
        return active === tool.id || (tool.children?.some((c) => c.id === active) ?? false);
    }

    protected getEffectiveIcon(tool: Tool): string {
        const active = this.activeMode();
        return tool.children?.find((c) => c.id === active)?.iconName ?? tool.iconName;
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

    ngOnDestroy(): void {
        this.cancelLongPress();
        this.operationSessionService.cancelActive();
    }
}
