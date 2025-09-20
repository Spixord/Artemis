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
    this.workspaceManager.register({
      id: 'viewport',
      title: 'Viewport',
      iconName: 'lucideMonitor',
      component: ViewportWorkspaceComponent,
      category: 'main',
    });

    this.workspaceManager.register({
      id: 'library',
      title: 'Library',
      iconName: 'lucideLibrary',
      component: LibraryWorkspaceComponent,
      category: 'main',
    });

    this.workspaceManager.register({
      id: 'scene-outliner',
      title: 'Scene Outliner',
      iconName: 'lucideListTree',
      component: SceneOutlinerWorkspaceComponent,
      category: 'main',
    });
  }

  setDefaultActiveWorkspaces(): void {
    // Set different workspaces active for different containers
    this.workspaceManager.setActive('viewport', 'main-center');
    this.workspaceManager.setActive('library', 'main-left');
    this.workspaceManager.setActive('scene-outliner', 'main-right');
  }
}
