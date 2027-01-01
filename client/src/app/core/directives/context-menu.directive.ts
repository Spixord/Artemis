import { Directive, HostListener, inject, input } from '@angular/core';
import { ContextMenuService } from '@services/core/context-menu.service';
import { CommandRegistryService } from '@services/core/command-registry.service';

@Directive({
    selector: '[artemisContextMenu]',
})
export class ContextMenuDirective {
    readonly menuTitle = input<string | undefined>(undefined);
    readonly workspace = input.required<string>({ alias: 'artemisContextMenu' });

    private readonly commandRegistryService = inject(CommandRegistryService);
    private readonly contextMenuService = inject(ContextMenuService);

    private rightButtonDown = false;
    private rightDownX = 0;
    private rightDownY = 0;
    private rightDragged = false;

    private readonly dragThreshold = 4; // px

    @HostListener('pointerdown', ['$event'])
    onPointerDown(event: PointerEvent): void {
        if (event.button !== 2) {
            return;
        }

        this.rightButtonDown = true;
        this.rightDragged = false;
        this.rightDownX = event.clientX;
        this.rightDownY = event.clientY;
    }

    @HostListener('pointermove', ['$event'])
    onPointerMove(event: PointerEvent): void {
        if (!this.rightButtonDown) {
            return;
        }

        const dx = Math.abs(event.clientX - this.rightDownX);
        const dy = Math.abs(event.clientY - this.rightDownY);

        if (dx > this.dragThreshold || dy > this.dragThreshold) {
            this.rightDragged = true;
        }
    }

    @HostListener('pointerup', ['$event'])
    @HostListener('pointercancel')
    onPointerEnd(): void {
        this.rightButtonDown = false;
    }

    @HostListener('contextmenu', ['$event'])
    onRightClick(event: MouseEvent): void {
        event.preventDefault();
        event.stopPropagation();

        if (this.rightDragged) {
            this.rightDragged = false;
            return;
        }

        const items = this.commandRegistryService.getAvailableActions(this.workspace());
        this.contextMenuService.openContextMenu(event, items, this.menuTitle());

        this.rightDragged = false;
        this.rightButtonDown = false;
    }
}
