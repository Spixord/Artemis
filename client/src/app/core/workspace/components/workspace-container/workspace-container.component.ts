import { ChangeDetectionStrategy, Component, inject, input, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Subscription } from 'rxjs';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideBox, lucideLibrary, lucideListTree, lucideMonitor, lucideNetwork, lucideX } from '@ng-icons/lucide';

import { WorkspaceManagerService } from '../../services/workspace-manager.service';
import { ContainerTabs, WorkspaceContainer, WorkspaceDef, WorkspaceTab } from '../../models/workspace';
import { WorkspaceTabSelectorComponent } from '../workspace-tab-selector/workspace-tab-selector.component';

@Component({
    changeDetection: ChangeDetectionStrategy.OnPush,
    selector: 'app-workspace-container',
    templateUrl: './workspace-container.component.html',
    standalone: true,
    imports: [CommonModule, NgIcon, WorkspaceTabSelectorComponent],
    viewProviders: [provideIcons({ lucideX, lucideMonitor, lucideLibrary, lucideListTree, lucideNetwork, lucideBox })],
})
export class WorkspaceContainerComponent implements OnInit, OnDestroy {
    private readonly workspaceManagerService = inject(WorkspaceManagerService);

    readonly container = input.required<WorkspaceContainer>();

    containerTabs: ContainerTabs = { tabs: [], activeTabId: null };
    activeWorkspace: WorkspaceDef | null = null;

    private subscription = new Subscription();

    ngOnInit(): void {
        this.subscription.add(
            this.workspaceManagerService.getContainerTabs$(this.container()).subscribe((tabs) => {
                this.containerTabs = tabs;
            }),
        );

        this.subscription.add(
            this.workspaceManagerService.getActive$(this.container()).subscribe((workspace) => {
                this.activeWorkspace = workspace;
            }),
        );
    }

    ngOnDestroy(): void {
        this.subscription.unsubscribe();
    }

    selectTab(tabId: string): void {
        this.workspaceManagerService.setActiveTab(tabId, this.container());
    }

    closeTab(event: Event, tabId: string): void {
        event.stopPropagation();
        this.workspaceManagerService.closeTab(tabId, this.container());
    }

    addNewTab(workspaceId: string): void {
        this.workspaceManagerService.addTab(workspaceId, this.container(), true);
    }

    getWorkspaceForTab(tab: WorkspaceTab): WorkspaceDef | undefined {
        return this.workspaceManagerService.get(tab.workspaceId);
    }

    getTabInputs(tab: WorkspaceTab): Record<string, unknown> {
        const inputs: Record<string, unknown> = {
            container: this.container(),
            active: tab.id === this.containerTabs.activeTabId,
        };

        if (tab.viewportId !== undefined) {
            inputs['viewportId'] = tab.viewportId;
        }

        return inputs;
    }
}
