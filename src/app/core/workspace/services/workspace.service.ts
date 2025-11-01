import { Injectable } from '@angular/core';
import { combineLatest, map, Observable } from 'rxjs';
import { LayoutService } from '@services/core/layout.service';

export interface WorkspaceInsets {
  left: number;
  right: number;
}

@Injectable({
  providedIn: 'root',
})
export class WorkspaceService {
  public readonly workspaceInsets$: Observable<WorkspaceInsets>;

  constructor(private layout: LayoutService) {
    this.workspaceInsets$ = combineLatest([
      this.layout.getLeftSidebarWidth$(),
      this.layout.getRightSidebarWidth$(),
    ]).pipe(map(([left, right]) => ({ left, right })));
  }

  getWorkspaceInsets(): Observable<WorkspaceInsets> {
    return this.workspaceInsets$;
  }
}
