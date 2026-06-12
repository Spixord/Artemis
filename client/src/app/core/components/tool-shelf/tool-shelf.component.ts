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
import { ModeManagerService } from '@core/mode/services/mode-manager.service';
import { Mode } from '@core/mode/models/mode.model';
import { EditModeControllerService } from '@core/mode/services/edit-mode-controller.service';
import { CdkConnectedOverlay, CdkOverlayOrigin, ConnectedPosition } from '@angular/cdk/overlay';
import { EditOperation } from '@core/tools/types/operation.types';

@Component({
    selector: 'app-tool-shelf',
    standalone: true,
    imports: [CommonModule, NgIcon, CdkOverlayOrigin, CdkConnectedOverlay],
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
    private readonly editModeControllerService = inject(EditModeControllerService);
    private readonly modeManagerService = inject(ModeManagerService);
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
            offsetY: -8, // negative = gap above button, not toward it
        },
        {
            // fallback: show below if no space above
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

        // Subscribe to active tools based on current mode
        this.toolRegistryService.activeTools$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((tools) => {
            this.tools.set(tools);
        });
    }

    /**
     * Register action handlers for all tools
     */
    private registerToolActions(): void {
        this.toolRegistryService.registerToolActions({
            // Object mode tools
            cursor: () => this.setTransformMode('cursor'),
            'box-select': () => this.setBoxSelectMode(),
            translate: () => this.setTransformMode('translate'),
            rotate: () => this.setTransformMode('rotate'),
            scale: () => this.setTransformMode('scale'),

            // Edit mode tools
            extrude: () => this.activateEditModeTool(EditOperation.EXTRUDE),
            'loop-cut': () => console.log('Loop cut tool - TODO'),
            knife: () => console.log('Knife tool - TODO'),
        });
    }

    /**
     * Activate an edit mode tool (extrude, inset, bevel, etc.)
     */
    private activateEditModeTool(operation: EditOperation): void {
        if (!this.modeManagerService.isMode(Mode.EDIT)) {
            console.warn(`${operation} tool only available in EDIT mode`);
            return;
        }

        // Deactivate any active transform gizmos
        this.objectSelectionService.setTransformMode('cursor');

        const selectedIndices = this.objectSelectionService.getSelectedSubElements();
        if (selectedIndices.length === 0) {
            console.warn(`No sub-elements selected for ${operation}`);
            return;
        }

        this.activeMode.set(operation);
    }

    /**
     * Execute a tool action
     */
    protected async onToolClick(event: MouseEvent, tool: Tool): Promise<void> {
        if (this.suppressNextClick) {
            this.suppressNextClick = false;
            event.preventDefault();
            event.stopPropagation();
            return;
        }

        // Short press: activate last used child, or the tool itself
        const targetId = this.lastSelectedChild.get(tool.id) ?? tool.id;
        await this.toolRegistryService.executeTool(targetId);

        const allTools = this.tools();
        const resolved = allTools.flatMap((t) => [t, ...(t.children ?? [])]).find((t) => t.id === targetId);
        if (resolved) {
            this.activeMode.set(resolved.mode);
        }
    }

    /**
     * Set the transform mode (object mode tools)
     */
    private setTransformMode(mode: TransformMode): void {
        // If in edit mode with active gizmo, cancel it first
        if (this.modeManagerService.isMode(Mode.EDIT) && this.editModeControllerService.isOperationActive()) {
            this.editModeControllerService.cancelOperation();
        }

        this.activeMode.set(mode);
        this.objectSelectionService.setTransformMode(mode);
        this.sceneFacadeService.render();
    }

    /**
     * Check if a tool is currently active
     */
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

    ngOnDestroy(): void {
        this.cancelLongPress();
    }
}
