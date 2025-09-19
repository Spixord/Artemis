import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';
import { WorkspaceContainer, WorkspaceDef } from '../models/workspace';

@Injectable({
  providedIn: 'root',
})
export class WorkspaceManagerService {
  private workspaces = new Map<string, WorkspaceDef>();

  // Separate active workspace for each container
  private activeWorkspaces$ = {
    main: new BehaviorSubject<WorkspaceDef | null>(null),
    left: new BehaviorSubject<WorkspaceDef | null>(null),
    right: new BehaviorSubject<WorkspaceDef | null>(null),
  };

  register(workspace: WorkspaceDef): void {
    this.workspaces.set(workspace.id, workspace);
  }

  unregister(id: string): void {
    const workspace = this.workspaces.get(id);
    if (workspace) {
      if (this.activeWorkspaces$[workspace.category].value?.id === id) {
        this.activeWorkspaces$[workspace.category].next(null);
      }
    }
    this.workspaces.delete(id);
  }

  setActive(id: string, container: WorkspaceContainer): void {
    const workspace = this.workspaces.get(id);
    if (workspace && workspace.category === container) {
      this.activeWorkspaces$[container].next(workspace);
    }
  }

  getActive$(container: WorkspaceContainer): Observable<WorkspaceDef | null> {
    return this.activeWorkspaces$[container].asObservable();
  }

  getActiveWorkspace(container: WorkspaceContainer): WorkspaceDef | null {
    return this.activeWorkspaces$[container].value;
  }

  getAll(): WorkspaceDef[] {
    return Array.from(this.workspaces.values());
  }

  getByCategory(category: WorkspaceContainer): WorkspaceDef[] {
    return Array.from(this.workspaces.values()).filter(
      (w) => w.category === category,
    );
  }

  get(id: string): WorkspaceDef | undefined {
    return this.workspaces.get(id);
  }
}
