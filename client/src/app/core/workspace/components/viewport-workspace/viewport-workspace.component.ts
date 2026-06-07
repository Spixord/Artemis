import { ChangeDetectionStrategy, Component, effect, inject, input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ViewportIdService } from '@core/workspace/services/viewport-id.service';
import { WorkspaceContainer } from '@core/workspace/models/workspace';
import { BaseWorkspaceComponent } from '@core/workspace/components/base-workspace/base-workspace.component';
import { WorkspaceSwitcherComponent } from '@core/workspace/components/workspace-switcher/workspace-switcher.component';
import { ModeSwitcherComponent } from '@core/mode/components/mode-switcher/mode-switcher.component';
import { OverlaySwitcherComponent } from '@core/domains/modeling/components/overlay-switcher/overlay-switcher.component';
import { ViewportShadingComponent } from '@components/viewport-shading/viewport-shading.component';
import { ThreeCanvasComponent } from '@three-canvas/three-canvas.component';
import { ViewportExecutionContextService } from '@core/workspace/services/viewport-context.service';
import { ToolShelfComponent } from '@components/tool-shelf/tool-shelf.component';

@Component({
    changeDetection: ChangeDetectionStrategy.OnPush,
    selector: 'app-viewport-workspace',
    standalone: true,
    imports: [
        CommonModule,
        BaseWorkspaceComponent,
        WorkspaceSwitcherComponent,
        ModeSwitcherComponent,
        OverlaySwitcherComponent,
        ViewportShadingComponent,
        ThreeCanvasComponent,
        ToolShelfComponent,
    ],
    templateUrl: './viewport-workspace.component.html',
})
export class ViewportWorkspaceComponent {
    readonly container = input.required<WorkspaceContainer>();
    readonly active = input<boolean>(false);
    readonly viewportId = input<number>(ViewportIdService.NONE);
}
