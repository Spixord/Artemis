import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { AssetManagerComponent } from '@features/files/components/asset-manager/asset-manager.component';
import { BaseWorkspaceComponent } from '@core/workspace/components/base-workspace/base-workspace.component';
import { WorkspaceContainer } from '@core/workspace/models/workspace';

@Component({
    changeDetection: ChangeDetectionStrategy.OnPush,
    selector: 'artemis-asset-manager-workspace',
    standalone: true,
    imports: [BaseWorkspaceComponent, AssetManagerComponent],
    templateUrl: './asset-manager-workspace.component.html',
})
export class AssetManagerWorkspaceComponent {
    // Supplied by WorkspaceContainerComponent for every workspace tab.
    readonly container = input.required<WorkspaceContainer>();
    readonly active = input<boolean>(false);
    readonly tabId = input<string>();
}
