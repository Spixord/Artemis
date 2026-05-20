import { ChangeDetectionStrategy, Component, HostListener, inject, input, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideChevronDown, lucideWorkflow } from '@ng-icons/lucide';
import { WorkspaceManagerService } from '../../services/workspace-manager.service';
import { WorkspaceContainer, WorkspaceDef } from '../../models/workspace';
import { Subscription } from 'rxjs';

@Component({
    changeDetection: ChangeDetectionStrategy.OnPush,
    selector: 'app-workspace-switcher',
    templateUrl: './workspace-switcher.component.html',
    standalone: true,
    imports: [CommonModule, NgIcon],
    viewProviders: [
        provideIcons({
            lucideChevronDown,
            lucideWorkflow,
        }),
    ],
})
export class WorkspaceSwitcherComponent implements OnInit, OnDestroy {
    readonly container = input.required<WorkspaceContainer>();

    currentWorkspace: WorkspaceDef | null = null;
    availableWorkspaces: WorkspaceDef[] = [];
    isDropdownOpen = false;

    private subscription = new Subscription();

    private readonly workspaceManagerService = inject(WorkspaceManagerService);

    ngOnInit(): void {
        this.subscription.add(
            this.workspaceManagerService.getActive$(this.container()).subscribe((workspace) => {
                this.currentWorkspace = workspace;
            }),
        );

        // Get all available workspaces (they're all in 'main' category)
        this.availableWorkspaces = this.workspaceManagerService.getByCategory();
    }

    ngOnDestroy(): void {
        this.subscription.unsubscribe();
    }

    toggleDropdown(): void {
        this.isDropdownOpen = !this.isDropdownOpen;
    }

    selectWorkspace(workspace: WorkspaceDef): void {
        this.workspaceManagerService.setActive(workspace.id, this.container());
        this.isDropdownOpen = false;
    }

    @HostListener('document:click', ['$event'])
    onDocumentClick(event: Event): void {
        const target = event.target as Element;
        if (!target.closest('.workspace-switcher')) {
            this.isDropdownOpen = false;
        }
    }
}
