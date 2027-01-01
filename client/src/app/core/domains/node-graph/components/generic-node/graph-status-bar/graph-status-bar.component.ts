import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ViewportState } from '@core/domains/node-graph/types/node-graph.types';
import { provideIcons } from '@ng-icons/core';
import { lucideInfo } from '@ng-icons/lucide';
import { PanelTab } from '@shared/panel/panel.types';
import { PanelTabsComponent } from '@shared/panel/components/panel-tabs.component';

@Component({
    selector: 'artemis-graph-status-bar',
    standalone: true,
    imports: [CommonModule, PanelTabsComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    templateUrl: './graph-status-bar.component.html',
    viewProviders: [
        provideIcons({
            lucideInfo,
        }),
    ],
})
export class GraphStatusBarComponent {
    readonly nodeCount = input<number>(0);
    readonly connectionCount = input<number>(0);
    readonly viewport = input<ViewportState | null | undefined>(null);

    readonly zoomPercent = computed(() => {
        const zoom = this.viewport()?.zoom ?? 1;
        return `${Math.round(zoom * 100)}`;
    });

    readonly statusbarTabs = computed<PanelTab[]>(() => [
        {
            id: 'graph-info',
            iconName: 'lucideInfo',
            noTheme: true,
            type: 'dropdown' as const,
            children: [
                {
                    id: 'nodeCount',
                    label: `${this.nodeCount()} nodes`,
                },
                {
                    id: 'connectionCount',
                    label: `${this.connectionCount()} connections`,
                },
                {
                    id: 'zoom',
                    label: `${this.zoomPercent()}%`,
                },
            ],
        },
    ]);
}
