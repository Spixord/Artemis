import { Directive, ElementRef, inject, input, OnDestroy } from '@angular/core';
import { ToolRegistryService } from '@core/tools/services/tool-registry.service';
import { TOOL_SURFACE } from '@core/tools/types/tool-surface.token';
import { ShortcutTarget, ToolShortcutService } from '../services/tool-shortcut.service';

/** Put on the root element of a workspace that provides ToolRegistryService + TOOL_SURFACE. */
@Directive({
    selector: '[artemisShortcutScope]',
    standalone: true,
    host: {
        '(pointerenter)': 'enter()',
        '(pointerleave)': 'leave()',
    },
})
export class ShortcutScopeDirective implements OnDestroy {
    private readonly toolShortcutService = inject(ToolShortcutService);
    private readonly toolRegistryService = inject(ToolRegistryService);

    readonly viewportId = input<number | null>(null);

    private readonly target: ShortcutTarget = {
        scope: inject(TOOL_SURFACE),
        element: inject<ElementRef<HTMLElement>>(ElementRef).nativeElement,
        viewportId: () => this.viewportId(),
        has: (toolId) => this.toolRegistryService.hasTool(toolId) || this.toolRegistryService.hasShortcutAction(toolId),
        run: (toolId) =>
            this.toolRegistryService.hasShortcutAction(toolId)
                ? this.toolRegistryService.runShortcutAction(toolId)
                : this.toolRegistryService.executeTool(toolId),
    };

    enter(): void {
        this.toolShortcutService.setHovered(this.target);
    }

    leave(): void {
        this.toolShortcutService.clearHovered(this.target);
    }

    ngOnDestroy(): void {
        this.leave();
    }
}
