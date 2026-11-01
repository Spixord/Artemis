import { ChangeDetectionStrategy, ChangeDetectorRef, Component, inject, input, OnDestroy, OnInit } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
    lucideBox,
    lucideCheck,
    lucideChevronDown,
    lucideFolderOpen,
    lucideLibrary,
    lucideListTree,
    lucideMonitor,
    lucideNetwork,
    lucideWorkflow,
} from '@ng-icons/lucide';
import { Subscription } from 'rxjs';

import { WorkspaceManagerService } from '../../services/workspace-manager.service';
import { WorkspaceContainer, WorkspaceDef } from '../../models/workspace';
import { ArtemisButtonComponent } from '@shared/components/button';
import {
    ArtemisDropdownComponent,
    ArtemisDropdownPanelDirective,
    ArtemisDropdownTriggerDirective,
} from '@shared/components/dropdown';

@Component({
    selector: 'artemis-workspace-switcher',
    standalone: true,
    templateUrl: './workspace-switcher.component.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        NgIcon,
        ArtemisButtonComponent,
        ArtemisDropdownComponent,
        ArtemisDropdownTriggerDirective,
        ArtemisDropdownPanelDirective,
    ],
    providers: [
        provideIcons({
            lucideBox,
            lucideCheck,
            lucideChevronDown,
            lucideLibrary,
            lucideListTree,
            lucideMonitor,
            lucideNetwork,
            lucideFolderOpen,
            lucideWorkflow,
        }),
    ],
})
export class WorkspaceSwitcherComponent implements OnInit, OnDestroy {
    readonly container = input.required<WorkspaceContainer>();

    currentWorkspace: WorkspaceDef | null = null;
    availableWorkspaces: WorkspaceDef[] = [];

    private readonly workspaceManagerService = inject(WorkspaceManagerService);
    private readonly cdr = inject(ChangeDetectorRef);
    private readonly subscription = new Subscription();

    ngOnInit(): void {
        this.subscription.add(
            this.workspaceManagerService.getActive$(this.container()).subscribe((workspace) => {
                this.currentWorkspace = workspace;
                this.cdr.markForCheck();
            }),
        );

        this.availableWorkspaces = this.workspaceManagerService.getByCategory();
    }

    ngOnDestroy(): void {
        this.subscription.unsubscribe();
    }

    selectWorkspace(workspace: WorkspaceDef): void {
        this.workspaceManagerService.setActive(workspace.id, this.container());
    }
}
