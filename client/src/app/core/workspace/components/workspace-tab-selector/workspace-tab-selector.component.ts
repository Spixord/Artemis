import { ChangeDetectionStrategy, Component, inject, input, OnInit, output } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucidePlus, lucideWorkflow } from '@ng-icons/lucide';

import { WorkspaceContainer, WorkspaceDef } from '../../models/workspace';
import { WorkspaceManagerService } from '@core/workspace/services/workspace-manager.service';
import { ArtemisButtonComponent } from '@shared/components/button';
import {
    ArtemisDropdownComponent,
    ArtemisDropdownPanelDirective,
    ArtemisDropdownTriggerDirective,
} from '@shared/components/dropdown';

@Component({
    selector: 'artemis-workspace-tab-selector',
    standalone: true,
    templateUrl: './workspace-tab-selector.component.html',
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
            lucidePlus,
            lucideWorkflow,
        }),
    ],
})
export class WorkspaceTabSelectorComponent implements OnInit {
    readonly container = input.required<WorkspaceContainer>();
    readonly variant = input<'icon' | 'full'>('icon');

    readonly workspaceSelected = output<string>();

    availableWorkspaces: WorkspaceDef[] = [];

    private readonly workspaceManagerService = inject(WorkspaceManagerService);

    ngOnInit(): void {
        this.availableWorkspaces = this.workspaceManagerService.getByContainer(this.container());
    }

    selectWorkspace(workspace: WorkspaceDef): void {
        this.workspaceSelected.emit(workspace.id);
    }
}
