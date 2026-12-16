import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { PanelModule } from '@shared/panel/panel.module';
import { PanelTab, PanelTabsTheme } from '@shared/panel/panel.types';
import { LayoutService } from '@services/core/layout.service';
import { ErrorNotificationComponent } from '@core/errors/components/error-notification.component';
import { DesktopConnectionPanelComponent } from '@app/integration/desktop-connection-panel.component';

@Component({
    changeDetection: ChangeDetectionStrategy.OnPush,
    selector: 'artemis-statusbar',
    standalone: true,
    imports: [PanelModule, ErrorNotificationComponent, DesktopConnectionPanelComponent],
    templateUrl: './statusbar.component.html',
    styles: [],
})
export class StatusbarComponent {
    private readonly layoutService = inject(LayoutService);

    statusbarTheme: PanelTabsTheme = {
        tab: {
            base: 'flex items-center px-3 py-1 text-xs font-medium rounded-t-md',
            active: 'border border-ui-border bg-neutral-800 text-white',
            inactive: 'border border-transparent text-neutral-300',
            disabled: 'text-neutral-500 cursor-not-allowed',
            hover: 'hover:text-white hover:bg-neutral-800',
        },
        badge: {
            base: 'ml-2 px-1.5 py-0.5 text-xs bg-blue-500 text-white rounded-full',
        },
    };

    toolbarTabs: PanelTab[] = [
        {
            id: 'editor',
            label: 'Editor',
            type: 'tab' as const,
        },
        {
            id: 'render',
            label: 'Render',
            type: 'tab' as const,
        },
    ];

    activeTab = 'editor';

    onTabChange(tabId: string): void {
        this.activeTab = tabId;
        this.layoutService.setConfiguration(tabId);
    }
}
