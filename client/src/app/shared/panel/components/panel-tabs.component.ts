import { ChangeDetectionStrategy, Component, input, model, output } from '@angular/core';
import { NgIcon } from '@ng-icons/core';

import {
    ArtemisDropdownComponent,
    ArtemisDropdownPanelDirective,
    ArtemisDropdownTriggerDirective,
} from '@shared/components/dropdown';

import { PanelTab, PanelTabDropdownItem, PanelTabsTheme } from '../panel.types';
import { NgClass, NgTemplateOutlet } from '@angular/common';
import { ArtemisButtonComponent } from '@shared/components/button';

@Component({
    selector: 'artemis-panel-tabs',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    templateUrl: './panel-tabs.component.html',
    imports: [
        NgIcon,
        NgClass,
        NgTemplateOutlet,
        ArtemisDropdownComponent,
        ArtemisDropdownPanelDirective,
        ArtemisDropdownTriggerDirective,
        ArtemisButtonComponent,
    ],
})
export class PanelTabsComponent {
    readonly theme = input<PanelTabsTheme>();
    readonly tabs = input<PanelTab[]>([]);

    readonly activeTab = model<string | undefined>(undefined);

    readonly tabClick = output<PanelTab>();

    readonly dropdownItemClick = output<{
        tab: PanelTab;
        item: PanelTabDropdownItem;
    }>();

    selectTab(tab: PanelTab): void {
        if (tab.disabled) {
            return;
        }

        this.activeTab.set(tab.id);
        this.tabClick.emit(tab);
    }

    selectDropdownItem(tab: PanelTab, item: PanelTabDropdownItem, rootDropdown: ArtemisDropdownComponent): void {
        if (item.disabled || item.children?.length) {
            return;
        }

        item.action?.();

        this.dropdownItemClick.emit({
            tab,
            item,
        });

        // A nested submenu is rendered in a separate CDK overlay.
        // Explicitly close the root menu as well.
        rootDropdown.close();
    }

    getTabClasses(tab: PanelTab, dropdownOpen = false): string {
        if (tab.noTheme) {
            return '';
        }

        const theme = this.theme();
        const active = tab.id === this.activeTab() || dropdownOpen;

        const classes = [
            theme?.tab?.base ??
                'inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium transition-colors ' +
                    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-focus',
        ];

        if (tab.disabled) {
            classes.push(theme?.tab?.disabled ?? 'cursor-not-allowed text-ui-text-subtle opacity-50');
        } else if (active) {
            classes.push(theme?.tab?.active ?? 'bg-ui-interactive-active text-ui-text');
        } else {
            classes.push(
                theme?.tab?.inactive ?? 'text-ui-text-muted',
                theme?.tab?.hover ?? 'hover:bg-ui-interactive-hover hover:text-ui-text',
            );
        }

        return classes.join(' ');
    }

    getBadgeClasses(): string {
        return (
            this.theme()?.badge?.base ??
            'ml-1.5 inline-flex items-center rounded-full bg-ui-status-danger px-1.5 py-0.5 text-xs font-medium ' +
                'leading-none text-ui-action-danger-foreground'
        );
    }
}
