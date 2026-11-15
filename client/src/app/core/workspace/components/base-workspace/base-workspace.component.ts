import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { WorkspaceContainer } from '../../models/workspace';

@Component({
    changeDetection: ChangeDetectionStrategy.OnPush,
    selector: 'artemis-base-workspace',
    templateUrl: './base-workspace.component.html',
    standalone: true,
    imports: [CommonModule],
})
export class BaseWorkspaceComponent {
    readonly container = input.required<WorkspaceContainer>();
}
