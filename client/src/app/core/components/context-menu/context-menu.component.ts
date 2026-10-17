import { ChangeDetectionStrategy, Component, inject, input, OnInit } from '@angular/core';
import { ContextMenuService } from '@services/core/context-menu.service';
import { lucideBox, lucideChevronRight, lucideLayers, lucideMousePointer2 } from '@ng-icons/lucide';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { ArtemisTextComponent } from '@shared/components/text';
import { ArtemisButtonComponent } from '@shared/components/button';

export type ContextMenuItem = {
    label: string;
    icon?: string;
    action?: () => void;
    disabled?: boolean;
    submenu?: ContextMenuItem[];
    separator?: boolean;
};

@Component({
    changeDetection: ChangeDetectionStrategy.OnPush,
    selector: 'artemis-context-menu',
    viewProviders: [
        provideIcons({
            lucideChevronRight,
            lucideBox,
            lucideMousePointer2,
            lucideLayers,
        }),
    ],
    templateUrl: './context-menu.component.html',
    imports: [NgIcon, ArtemisTextComponent, ArtemisButtonComponent],
})
export class ContextMenuComponent implements OnInit {
    readonly items = input<ContextMenuItem[]>();
    readonly title = input<string>();
    readonly level = input<number>(0);

    private readonly contextMenuService = inject(ContextMenuService);

    ngOnInit(): void {
        if (this.level() === 0) {
            setTimeout(() => {
                const first = document.querySelector('.context-menu-item') as HTMLElement;
                first?.focus();
            });
        }
    }

    onMouseEnter(item: ContextMenuItem, event: MouseEvent): void {
        if (item.disabled || item.separator) {
            return;
        }

        if (item.submenu) {
            const target = event.currentTarget as HTMLElement;
            const rect = target.getBoundingClientRect();

            this.contextMenuService.openSubmenu({ x: rect.right, y: rect.top }, item.submenu, this.level() + 1);
        } else {
            this.contextMenuService.closeLevelsFrom(this.level() + 1);
        }
    }

    onClick(item: ContextMenuItem): void {
        if (item.disabled || item.separator || item.submenu) {
            return;
        }
        item.action?.();
        this.contextMenuService.closeAll();
    }

    onKeyDown(event: KeyboardEvent, item: ContextMenuItem): void {
        if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            this.onClick(item);
        }
    }
}
