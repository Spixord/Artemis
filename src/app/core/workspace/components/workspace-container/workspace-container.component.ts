import { Component, Injector, Input, OnDestroy, OnInit } from '@angular/core';
import { WorkspaceManagerService } from '../../services/workspace-manager.service';
import { CommonModule } from '@angular/common';
import { Subscription } from 'rxjs';
import {
  ContainerTabs,
  WorkspaceContainer,
  WorkspaceDef,
  WorkspaceTab,
} from '../../models/workspace';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideX } from '@ng-icons/lucide';
import { WorkspaceTabSelectorComponent } from '../workspace-tab-selector/workspace-tab-selector.component';

@Component({
  selector: 'app-workspace-container',
  templateUrl: './workspace-container.component.html',
  standalone: true,
  imports: [CommonModule, NgIcon, WorkspaceTabSelectorComponent],
  viewProviders: [
    provideIcons({
      lucideX,
    }),
  ],
})
export class WorkspaceContainerComponent implements OnInit, OnDestroy {
  @Input({ required: true }) container!: WorkspaceContainer;

  containerTabs: ContainerTabs = { tabs: [], activeTabId: null };
  activeWorkspace: WorkspaceDef | null = null;
  workspaceInjector!: Injector;

  private subscription = new Subscription();

  constructor(
    private workspaceManager: WorkspaceManagerService,
    private injector: Injector,
  ) {}

  ngOnInit(): void {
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
        .getContainerTabs$(this.container)
        .subscribe((tabs) => {
          this.containerTabs = tabs;
        }),
    );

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

  selectTab(tabId: string): void {
    this.workspaceManager.setActiveTab(tabId, this.container);
  }

  closeTab(event: Event, tabId: string): void {
    event.stopPropagation();
    this.workspaceManager.closeTab(tabId, this.container);
  }

  addNewTab(workspaceId: string): void {
    this.workspaceManager.addTab(workspaceId, this.container, true);
  }

  getWorkspaceForTab(tab: WorkspaceTab): WorkspaceDef | undefined {
    return this.workspaceManager.get(tab.workspaceId);
  }
}
