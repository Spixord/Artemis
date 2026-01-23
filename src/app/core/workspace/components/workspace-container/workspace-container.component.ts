import { ChangeDetectionStrategy, Component, inject, Injector, input, OnDestroy, OnInit } from '@angular/core';
import { WorkspaceManagerService } from '../../services/workspace-manager.service';
import { CommonModule } from '@angular/common';
import { Subscription } from 'rxjs';
import { ContainerTabs, WorkspaceContainer, WorkspaceDef, WorkspaceTab } from '../../models/workspace';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideX } from '@ng-icons/lucide';
import { WorkspaceTabSelectorComponent } from '../workspace-tab-selector/workspace-tab-selector.component';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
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
  private readonly workspaceManagerService = inject(WorkspaceManagerService);
  private readonly injector = inject(Injector);

  readonly container = input.required<WorkspaceContainer>();

  containerTabs: ContainerTabs = { tabs: [], activeTabId: null };
  activeWorkspace: WorkspaceDef | null = null;
  workspaceInjector!: Injector;

  private subscription = new Subscription();

  ngOnInit(): void {
    this.workspaceInjector = Injector.create({
      providers: [
        {
          provide: 'container',
          useValue: this.container(),
        },
      ],
      parent: this.injector,
    });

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
}
