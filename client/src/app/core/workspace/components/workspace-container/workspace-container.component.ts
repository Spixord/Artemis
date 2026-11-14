import { ChangeDetectionStrategy, Component, inject, Injector, input, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Subscription } from 'rxjs';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
    lucideBox,
    lucideFolderOpen,
    lucideLibrary,
    lucideListTree,
    lucideLoaderCircle,
    lucideMonitor,
    lucideNetwork,
    lucideX,
} from '@ng-icons/lucide';

import { WorkspaceManagerService } from '../../services/workspace-manager.service';
import { ContainerTabs, WorkspaceContainer, WorkspaceDef, WorkspaceTab } from '../../models/workspace';
import { WorkspaceTabSelectorComponent } from '../workspace-tab-selector/workspace-tab-selector.component';
import { PrimaryGraphSessionRegistryService } from '@core/workspace/services/primary-graph-session-registry.service';
import { SHARED_GRAPH_SESSION } from '@core/workspace/types/shared-graph-session.token';
import { TabJobOverlayComponent } from '@shared/components/tab-job-overlay/tab-job-overlay.component';
import { JobManagerService } from '@jobs/job-manager.service';
import { ArtemisButtonComponent } from '@shared/components/button';

@Component({
    changeDetection: ChangeDetectionStrategy.OnPush,
    selector: 'artemis-workspace-container',
    templateUrl: './workspace-container.component.html',
    standalone: true,
    imports: [CommonModule, NgIcon, WorkspaceTabSelectorComponent, TabJobOverlayComponent, ArtemisButtonComponent],
    viewProviders: [
        provideIcons({
            lucideX,
            lucideMonitor,
            lucideLibrary,
            lucideListTree,
            lucideNetwork,
            lucideBox,
            lucideFolderOpen,
            lucideLoaderCircle,
        }),
    ],
})
export class WorkspaceContainerComponent implements OnInit, OnDestroy {
    private readonly workspaceManagerService = inject(WorkspaceManagerService);
    private readonly primaryGraphSessionRegistryService = inject(PrimaryGraphSessionRegistryService);
    private readonly jobManagerService = inject(JobManagerService);
    private readonly injector = inject(Injector);

    readonly container = input.required<WorkspaceContainer>();

    containerTabs: ContainerTabs = { tabs: [], activeTabId: null };
    activeWorkspace: WorkspaceDef | null = null;

    /**
     * Stable injector identity for every workspace in this container that
     * participates in the primary graph-session sharing scheme.
     *
     * IMPORTANT:
     * Do not create Injector.create() from a template-called method.
     * The injector identity must remain stable across change detection.
     */
    private readonly sharedGraphInjector = Injector.create({
        providers: [
            {
                provide: SHARED_GRAPH_SESSION,
                useValue: this.primaryGraphSessionRegistryService.session,
            },
        ],
        parent: this.injector,
    });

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
        this.sharedGraphInjector.destroy();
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
            tabId: tab.id,
        };

        if (tab.viewportId !== undefined) {
            inputs['viewportId'] = tab.viewportId;
        }

        return inputs;
    }

    getTabInjector(tab: WorkspaceTab): Injector | undefined {
        const workspace = this.getWorkspaceForTab(tab);

        const sharesSession = workspace?.id === 'viewport' || (workspace?.id === 'node-graph' && tab.isPinned);

        return sharesSession ? this.sharedGraphInjector : undefined;
    }

    isTabBusy(tabId: string): boolean {
        return this.jobManagerService.getTabState(tabId).isBusy;
    }

    getTabJobCount(tabId: string): number {
        return this.jobManagerService.getTabState(tabId).activeJobCount;
    }
}
