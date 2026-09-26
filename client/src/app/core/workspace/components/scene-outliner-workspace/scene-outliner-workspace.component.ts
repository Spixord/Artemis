import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { SearchBarComponent } from '@core/components/search-bar/search-bar.component';
import { SceneOutlinerComponent } from '@core/components/scene-outliner/scene-outliner.component';
import { BaseWorkspaceComponent } from '@core/workspace/components/base-workspace/base-workspace.component';
import { WorkspaceContainer } from '@core/workspace/models/workspace';
import { WorkspaceSwitcherComponent } from '@core/workspace/components/workspace-switcher/workspace-switcher.component';

@Component({
    changeDetection: ChangeDetectionStrategy.OnPush,
    selector: 'app-scene-outliner-workspace',
    standalone: true,
    imports: [
        CommonModule,
        BaseWorkspaceComponent,
        SearchBarComponent,
        SceneOutlinerComponent,
        WorkspaceSwitcherComponent,
    ],
    templateUrl: './scene-outliner-workspace.component.html',
})
export class SceneOutlinerWorkspaceComponent {
    readonly container = input.required<WorkspaceContainer>();
    readonly active = input<boolean>(false);
}
