import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';
import { WorkspaceContainer, WorkspaceDef } from '../models/workspace';

@Injectable({
  providedIn: 'root',
})
export class WorkspaceManagerService {
  private workspaces = new Map<string, WorkspaceDef>();

  private activeWorkspaces$ = {
    'main-center': new BehaviorSubject<WorkspaceDef | null>(null),
    'main-left': new BehaviorSubject<WorkspaceDef | null>(null),
    'main-right': new BehaviorSubject<WorkspaceDef | null>(null),
  };

  register(workspace: WorkspaceDef): void {
    this.workspaces.set(workspace.id, workspace);
  }

  unregister(id: string): void {
    const workspace = this.workspaces.get(id);
    if (workspace) {
      // Clear from all containers if this workspace was active
      Object.keys(this.activeWorkspaces$).forEach((container) => {
        if (
          this.activeWorkspaces$[container as WorkspaceContainer].value?.id ===
          id
        ) {
          this.activeWorkspaces$[container as WorkspaceContainer].next(null);
        }
      });
    }
    this.workspaces.delete(id);
  }

  setActive(id: string, container: WorkspaceContainer): void {
    const workspace = this.workspaces.get(id);
    if (workspace) {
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

  getByCategory(): WorkspaceDef[] {
    return Array.from(this.workspaces.values());
  }

  get(id: string): WorkspaceDef | undefined {
    return this.workspaces.get(id);
  }
}
