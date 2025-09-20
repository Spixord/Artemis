import { Component, Injector, Input, OnDestroy, OnInit } from '@angular/core';
import { WorkspaceManagerService } from '../../services/workspace-manager.service';
import { CommonModule } from '@angular/common';
import { Subscription } from 'rxjs';
import { WorkspaceContainer, WorkspaceDef } from '../../models/workspace';

@Component({
  selector: 'app-workspace-container',
  templateUrl: './workspace-container.component.html',
  standalone: true,
  imports: [CommonModule],
})
export class WorkspaceContainerComponent implements OnInit, OnDestroy {
  @Input({ required: true }) container!: WorkspaceContainer;

  activeWorkspace: WorkspaceDef | null = null;
  workspaceInjector!: Injector;

  private subscription = new Subscription();

  constructor(
    private workspaceManager: WorkspaceManagerService,
    private injector: Injector,
  ) {}

  ngOnInit(): void {
    // Provides the container to the workspace component
    this.workspaceInjector = Injector.create({
      providers: [
        {
          provide: 'container',
          useValue: this.container,
        },
      ],
      parent: this.injector,
    });

    this.subscription.add(
      this.workspaceManager
        .getActive$(this.container)
        .subscribe((workspace) => {
          this.activeWorkspace = workspace;
        }),
    );
  }

  ngOnDestroy(): void {
    this.subscription.unsubscribe();
  }
}
