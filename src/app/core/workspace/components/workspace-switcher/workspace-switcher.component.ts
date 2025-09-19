import { Component, HostListener, Input, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideChevronDown, lucideWorkflow } from '@ng-icons/lucide';
import { WorkspaceManagerService } from '../../services/workspace-manager.service';
import { WorkspaceContainer, WorkspaceDef } from '../../models/workspace';
import { Subscription } from 'rxjs';

@Component({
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
  @Input() container!: WorkspaceContainer;
  @Input() compact: boolean = false;

  currentWorkspace: WorkspaceDef | null = null;
  availableWorkspaces: WorkspaceDef[] = [];
  isDropdownOpen = false;

  private subscription = new Subscription();

  constructor(private workspaceManager: WorkspaceManagerService) {}

  ngOnInit(): void {
    if (!this.container) {
      throw new Error(
        'WorkspaceSwitcherComponent: container input is required',
      );
    }

    // Subscribe to active workspace changes
    this.subscription.add(
      this.workspaceManager
        .getActive$(this.container)
        .subscribe((workspace) => {
          this.currentWorkspace = workspace;
        }),
    );

    // Get available workspaces for this container
    this.availableWorkspaces = this.workspaceManager.getByCategory(
      this.container,
    );
  }

  ngOnDestroy(): void {
    this.subscription.unsubscribe();
  }

  toggleDropdown(): void {
    this.isDropdownOpen = !this.isDropdownOpen;
  }

  selectWorkspace(workspace: WorkspaceDef): void {
    this.workspaceManager.setActive(workspace.id, this.container);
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
