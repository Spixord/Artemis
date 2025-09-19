import { Component, Input, OnDestroy, OnInit } from '@angular/core';
import { WorkspaceManagerService } from '../../services/workspace-manager.service';
import { CommonModule } from '@angular/common';
import { Subscription } from 'rxjs';
import { WorkspaceContainer, WorkspaceDef } from '../../models/workspace';
import { WorkspaceSwitcherComponent } from '../workspace-switcher/workspace-switcher.component';

@Component({
  selector: 'app-workspace-container',
  standalone: true,
  imports: [CommonModule, WorkspaceSwitcherComponent],
  templateUrl: './workspace-container.component.html',
})
export class WorkspaceContainerComponent implements OnInit, OnDestroy {
  @Input() container!: WorkspaceContainer;
  @Input() showSwitcher: boolean = true;
  @Input() compactSwitcher: boolean = false;

  activeWorkspace: WorkspaceDef | null = null;
  availableWorkspaces: WorkspaceDef[] = [];

  private subscription = new Subscription();

  constructor(private workspaceManager: WorkspaceManagerService) {}

  ngOnInit(): void {
    if (!this.container) {
      throw new Error(
        'WorkspaceContainerComponent: container input is required',
      );
    }

    this.subscription.add(
      this.workspaceManager
        .getActive$(this.container)
        .subscribe((workspace) => {
          this.activeWorkspace = workspace;
        }),
    );

    // Update available workspaces when workspaces are registered/unregistered
    this.availableWorkspaces = this.workspaceManager.getByCategory(
      this.container,
    );
  }

  ngOnDestroy(): void {
    this.subscription.unsubscribe();
  }
}
