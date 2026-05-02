import { ChangeDetectionStrategy, Component, inject, input, OnInit, output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ConnectedPosition, OverlayModule } from '@angular/cdk/overlay';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucidePlus, lucideWorkflow } from '@ng-icons/lucide';
import { WorkspaceContainer, WorkspaceDef } from '../../models/workspace';
import { WorkspaceManagerService } from '@core/workspace/services/workspace-manager.service';

@Component({
    changeDetection: ChangeDetectionStrategy.OnPush,
    selector: 'app-workspace-tab-selector',
    templateUrl: './workspace-tab-selector.component.html',
    standalone: true,
    imports: [CommonModule, OverlayModule, NgIcon],
    viewProviders: [
        provideIcons({
            lucidePlus,
            lucideWorkflow,
        }),
    ],
})
export class WorkspaceTabSelectorComponent implements OnInit {
    readonly container = input.required<WorkspaceContainer>();
    readonly variant = input<string>('icon');

    readonly workspaceSelected = output<string>();

    isDropdownOpen = false;
    availableWorkspaces: WorkspaceDef[] = [];

    private readonly workspaceManagerService = inject(WorkspaceManagerService);

    readonly overlayPositions: ConnectedPosition[] = [
        {
            originX: 'end',
            originY: 'bottom',
            overlayX: 'end',
            overlayY: 'top',
            offsetY: 8,
        },
        {
            originX: 'end',
            originY: 'top',
            overlayX: 'end',
            overlayY: 'bottom',
            offsetY: -8,
        },
    ];

    ngOnInit(): void {
        this.availableWorkspaces = this.workspaceManagerService.getByContainer(this.container());
    }

    toggleDropdown(): void {
        this.isDropdownOpen = !this.isDropdownOpen;
    }

    closeDropdown(): void {
        this.isDropdownOpen = false;
    }

    selectWorkspace(workspace: WorkspaceDef): void {
        this.workspaceSelected.emit(workspace.id);
        this.closeDropdown();
    }
}
