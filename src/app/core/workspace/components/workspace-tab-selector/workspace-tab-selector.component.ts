import { Component, EventEmitter, HostListener, inject, Input, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucidePlus, lucideWorkflow } from '@ng-icons/lucide';
import { WorkspaceManagerService } from '../../services/workspace-manager.service';
import { WorkspaceContainer, WorkspaceDef } from '../../models/workspace';

@Component({
  selector: 'app-workspace-tab-selector',
  templateUrl: './workspace-tab-selector.component.html',
  standalone: true,
  imports: [CommonModule, NgIcon],
  viewProviders: [
    provideIcons({
      lucidePlus,
      lucideWorkflow,
    }),
  ],
})
export class WorkspaceTabSelectorComponent {
  private readonly workspaceManagerService = inject(WorkspaceManagerService);

  @Input({ required: true }) container!: WorkspaceContainer;
  @Output() workspaceSelected = new EventEmitter<string>();

  isDropdownOpen = false;
  availableWorkspaces: WorkspaceDef[] = [];

  constructor(private workspaceManager: WorkspaceManagerService) {}

  ngOnInit(): void {
    this.availableWorkspaces = this.workspaceManager.getByContainer(this.container);
  }

  toggleDropdown(): void {
    this.isDropdownOpen = !this.isDropdownOpen;
  }

  selectWorkspace(workspace: WorkspaceDef): void {
    this.workspaceSelected.emit(workspace.id);
    this.isDropdownOpen = false;
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: Event): void {
    const target = event.target as Element;
    if (!target.closest('.workspace-tab-selector')) {
      this.isDropdownOpen = false;
    }
  }
}
