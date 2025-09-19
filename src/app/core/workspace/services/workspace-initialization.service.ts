// src/app/core/workspace/services/workspace-initialization.service.ts
import { inject, Injectable } from '@angular/core';
import { WorkspaceManagerService } from './workspace-manager.service';
import { ViewportWorkspaceComponent } from '../components/viewport-workspace/viewport-workspace.component';
import { SceneOutlinerWorkspaceComponent } from '../components/scene-outliner-workspace/scene-outliner-workspace.component';
import { LibraryWorkspaceComponent } from '../components/library-workspace/library-workspace.component';

@Injectable({
  providedIn: 'root',
})
export class WorkspaceInitializationService {
  private workspaceManager = inject(WorkspaceManagerService);

  initializeDefaultWorkspaces(): void {
    // Main workspace (viewport area)
    this.workspaceManager.register({
      id: 'viewport',
      title: 'Viewport',
      iconName: 'lucideMonitor',
      component: ViewportWorkspaceComponent,
      category: 'main',
    });

    // Left sidebar workspaces
    this.workspaceManager.register({
      id: 'library',
      title: 'Library',
      iconName: 'lucideLibrary',
      component: LibraryWorkspaceComponent,
      category: 'left',
    });

    // Right sidebar workspaces
    this.workspaceManager.register({
      id: 'scene-outliner',
      title: 'Scene Outliner',
      iconName: 'lucideList',
      component: SceneOutlinerWorkspaceComponent,
      category: 'right',
    });
  }

  setDefaultActiveWorkspaces(): void {
    this.workspaceManager.setActive('viewport', 'main');
    this.workspaceManager.setActive('library', 'left');
    this.workspaceManager.setActive('scene-outliner', 'right');
  }
}
