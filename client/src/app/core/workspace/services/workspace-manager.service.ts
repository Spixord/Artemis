import { inject, Injectable } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';
import { ContainerTabs, WorkspaceContainer, WorkspaceDef, WorkspaceTab } from '../models/workspace';
import { ViewportIdService } from '@core/workspace/services/viewport-id.service';

@Injectable({
    providedIn: 'root',
})
export class WorkspaceManagerService {
    private workspaces = new Map<string, WorkspaceDef>();
    private tabIdCounter = 0;

    private readonly viewportIdService = inject(ViewportIdService);

    // Now each container manages multiple tabs
    private containerTabs$ = {
        'main-center': new BehaviorSubject<ContainerTabs>({
            tabs: [],
            activeTabId: null,
        }),
        'main-left': new BehaviorSubject<ContainerTabs>({
            tabs: [],
            activeTabId: null,
        }),
        'main-right': new BehaviorSubject<ContainerTabs>({
            tabs: [],
            activeTabId: null,
        }),
    };

    register(workspace: WorkspaceDef): void {
        this.workspaces.set(workspace.id, workspace);
    }

    unregister(id: string): void {
        if (!this.workspaces.has(id)) {
            return;
        }

        (Object.keys(this.containerTabs$) as WorkspaceContainer[]).forEach((container) => {
            const current = this.containerTabs$[container].value;
            const removed = current.tabs.filter((t) => t.workspaceId === id);
            const kept = current.tabs.filter((t) => t.workspaceId !== id);

            removed.forEach((t) => {
                if (t.viewportId !== undefined) {
                    this.viewportIdService.release(t.viewportId);
                }
            });

            let newActiveId = current.activeTabId;
            if (newActiveId && !kept.find((t) => t.id === newActiveId)) {
                newActiveId = kept.length > 0 ? kept[0].id : null;
            }

            this.containerTabs$[container].next({ tabs: kept, activeTabId: newActiveId });
        });

        this.workspaces.delete(id);
    }

    // Add a new tab to a container
    addTab(workspaceId: string, container: WorkspaceContainer, makeActive = true, isPinned = false): string | null {
        const workspace = this.workspaces.get(workspaceId);

        if (!workspace || !this.canPlaceIn(workspace, container)) {
            return null;
        }

        const tabId = `tab-${this.tabIdCounter++}`;

        const viewportId = workspace.id === 'viewport' ? this.viewportIdService.allocate() : undefined;

        const newTab: WorkspaceTab = {
            id: tabId,
            workspaceId,
            title: workspace.title,
            isPinned,
            viewportId,
        };

        const current = this.containerTabs$[container].value;
        const updatedTabs = [...current.tabs, newTab];

        this.containerTabs$[container].next({
            tabs: updatedTabs,
            activeTabId: makeActive ? tabId : current.activeTabId,
        });

        return tabId;
    }

    // Close a tab
    closeTab(tabId: string, container: WorkspaceContainer): void {
        const current = this.containerTabs$[container].value;
        const tabIndex = current.tabs.findIndex((t) => t.id === tabId);

        if (tabIndex === -1) {
            return;
        }

        const closedTab = current.tabs[tabIndex];

        // Primary graph is a permanent workspace.
        if (closedTab.isPinned && closedTab.workspaceId === 'node-graph') {
            return;
        }

        const filteredTabs = current.tabs.filter((t) => t.id !== tabId);

        if (closedTab.viewportId !== undefined) {
            this.viewportIdService.release(closedTab.viewportId);
        }

        let newActiveId = current.activeTabId;

        if (current.activeTabId === tabId) {
            newActiveId = filteredTabs.length > 0 ? filteredTabs[Math.min(tabIndex, filteredTabs.length - 1)].id : null;
        }

        this.containerTabs$[container].next({
            tabs: filteredTabs,
            activeTabId: newActiveId,
        });
    }

    // Switch active tab
    setActiveTab(tabId: string, container: WorkspaceContainer): void {
        const current = this.containerTabs$[container].value;
        if (current.tabs.some((t) => t.id === tabId)) {
            this.containerTabs$[container].next({
                ...current,
                activeTabId: tabId,
            });
        }
    }

    setActive(workspaceId: string, container: WorkspaceContainer): void {
        const current = this.containerTabs$[container].value;

        if (current.activeTabId) {
            // Change the active tab's workspace type
            this.changeTabWorkspace(current.activeTabId, workspaceId, container);
        } else {
            // No active tab, create one
            this.addTab(workspaceId, container, true);
        }
    }

    changeTabWorkspace(tabId: string, workspaceId: string, container: WorkspaceContainer): boolean {
        const workspace = this.workspaces.get(workspaceId);
        if (!workspace || !this.canPlaceIn(workspace, container)) {
            return false;
        }

        const current = this.containerTabs$[container].value;
        const tabIndex = current.tabs.findIndex((t) => t.id === tabId);

        if (tabIndex === -1) {
            return false;
        }

        const updatedTabs = [...current.tabs];
        updatedTabs[tabIndex] = {
            ...updatedTabs[tabIndex],
            workspaceId: workspaceId,
            title: workspace.title,
        };

        this.containerTabs$[container].next({
            tabs: updatedTabs,
            activeTabId: current.activeTabId,
        });

        return true;
    }

    // Get container tabs observable
    getContainerTabs$(container: WorkspaceContainer): Observable<ContainerTabs> {
        return this.containerTabs$[container].asObservable();
    }

    // Get active workspace for container
    getActive$(container: WorkspaceContainer): Observable<WorkspaceDef | null> {
        return new Observable((subscriber) => {
            const sub = this.containerTabs$[container].subscribe((containerTabs) => {
                if (!containerTabs.activeTabId) {
                    subscriber.next(null);
                    return;
                }

                const activeTab = containerTabs.tabs.find((t) => t.id === containerTabs.activeTabId);
                if (activeTab) {
                    subscriber.next(this.workspaces.get(activeTab.workspaceId) || null);
                } else {
                    subscriber.next(null);
                }
            });

            return () => sub.unsubscribe();
        });
    }

    getActiveWorkspace(container: WorkspaceContainer): WorkspaceDef | null {
        const current = this.containerTabs$[container].value;
        if (!current.activeTabId) {
            return null;
        }

        const activeTab = current.tabs.find((t) => t.id === current.activeTabId);
        return activeTab ? this.workspaces.get(activeTab.workspaceId) || null : null;
    }

    getViewportId(tabId: string, container: WorkspaceContainer): number {
        const tab = this.containerTabs$[container].value.tabs.find((t) => t.id === tabId);
        return tab?.viewportId ?? ViewportIdService.NONE;
    }

    canPlaceIn(workspace: WorkspaceDef, container: WorkspaceContainer): boolean {
        if (workspace.placement === 'all') {
            return true;
        }
        if (workspace.placement === 'center-only') {
            return container === 'main-center';
        }
        if (workspace.placement === 'sidebars-only') {
            return container !== 'main-center';
        }
        return false;
    }

    snapshotAll(): Map<WorkspaceContainer, ContainerTabs> {
        const snapshot = new Map<WorkspaceContainer, ContainerTabs>();
        (Object.keys(this.containerTabs$) as WorkspaceContainer[]).forEach((container) => {
            const current = this.containerTabs$[container].value;
            snapshot.set(container, {
                tabs: current.tabs.map((t) => ({ ...t })),
                activeTabId: current.activeTabId,
            });
        });
        return snapshot;
    }

    clearAll(): void {
        (Object.keys(this.containerTabs$) as WorkspaceContainer[]).forEach((container) => {
            this.containerTabs$[container].next({ tabs: [], activeTabId: null });
        });
    }

    restoreAll(snapshot: Map<WorkspaceContainer, ContainerTabs>): void {
        (Object.keys(this.containerTabs$) as WorkspaceContainer[]).forEach((container) => {
            const current = this.containerTabs$[container].value;
            const snapshotIds = new Set((snapshot.get(container)?.tabs ?? []).map((t) => t.id));
            // Release any tabs that were added after the snapshot was taken
            current.tabs
                .filter((t) => !snapshotIds.has(t.id))
                .forEach((t) => {
                    if (t.viewportId !== undefined) {
                        this.viewportIdService.release(t.viewportId);
                    }
                });
            this.containerTabs$[container].next(snapshot.get(container) ?? { tabs: [], activeTabId: null });
        });
    }

    getByContainer(container: WorkspaceContainer): WorkspaceDef[] {
        return Array.from(this.workspaces.values()).filter((ws) => this.canPlaceIn(ws, container));
    }

    getByCategory(): WorkspaceDef[] {
        return Array.from(this.workspaces.values());
    }

    getAll(): WorkspaceDef[] {
        return Array.from(this.workspaces.values());
    }

    get(id: string): WorkspaceDef | undefined {
        return this.workspaces.get(id);
    }
}
