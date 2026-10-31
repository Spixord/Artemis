import { inject, Injectable } from '@angular/core';
import { WorkspaceManagerService } from './workspace-manager.service';
import { ViewportWorkspaceComponent } from '../components/viewport-workspace/viewport-workspace.component';
import { SceneOutlinerWorkspaceComponent } from '../components/scene-outliner-workspace/scene-outliner-workspace.component';
import { LibraryWorkspaceComponent } from '../components/library-workspace/library-workspace.component';
import { ShaderEditorWorkspaceComponent } from '@core/workspace/components/shader-editor-workspace/shader-editor-workspace.component';
import { NodeGraphWorkspaceComponent } from '../components/node-graph-workspace/node-graph-workspace.component';
import { AssetManagerWorkspaceComponent } from '@core/workspace/components/asset-manager-workspace/asset-manager-workspace.component';

@Injectable({
    providedIn: 'root',
})
export class WorkspaceInitializationService {
    private workspaceManager = inject(WorkspaceManagerService);

    initializeDefaultWorkspaces(): void {
        this.workspaceManager.register({
            placement: 'all',
            size: 'full-width',
            id: 'viewport',
            title: 'Viewport',
            iconName: 'lucideMonitor',
            component: ViewportWorkspaceComponent,
            category: 'main',
        });

        this.workspaceManager.register({
            placement: 'all',
            size: 'full-width',
            id: 'library',
            title: 'Library',
            iconName: 'lucideLibrary',
            component: LibraryWorkspaceComponent,
            category: 'main',
        });

        this.workspaceManager.register({
            placement: 'all',
            size: 'full-width',
            id: 'scene-outliner',
            title: 'Scene Outliner',
            iconName: 'lucideListTree',
            component: SceneOutlinerWorkspaceComponent,
            category: 'main',
        });

        this.workspaceManager.register({
            placement: 'center-only',
            size: 'full-width',
            id: 'shader-node-editor',
            title: 'Shader Node Editor',
            iconName: 'lucideNetwork',
            component: ShaderEditorWorkspaceComponent,
            category: 'main',
        });

        this.workspaceManager.register({
            placement: 'all',
            size: 'full-width',
            id: 'node-graph',
            title: 'Node Graph',
            iconName: 'lucideBox',
            component: NodeGraphWorkspaceComponent,
            category: 'main',
        });

        this.workspaceManager.register({
            placement: 'all',
            size: 'full-width',
            id: 'asset-manager',
            title: 'Assets',
            iconName: 'lucideFolderOpen',
            component: AssetManagerWorkspaceComponent,
            category: 'main',
        });
    }

    setDefaultActiveWorkspaces(): void {
        // Set different workspaces active for different containers
        this.workspaceManager.setActive('viewport', 'main-center');
        this.workspaceManager.setActive('library', 'main-left');
        this.workspaceManager.addTab('node-graph', 'main-right', true, true);
    }
}
