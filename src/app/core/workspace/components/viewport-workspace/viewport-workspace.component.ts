import { Component, Inject } from '@angular/core';
import { ThreeCanvasComponent } from '@features/three-canvas/three-canvas.component';
import { CommonModule } from '@angular/common';
import { ToolShelfComponent } from '@core/components/tool-shelf/tool-shelf.component';
import { ViewportShadingComponent } from '@core/components/viewport-shading/viewport-shading.component';
import { BaseWorkspaceComponent } from '@core/workspace/components/base-workspace/base-workspace.component';
import { WorkspaceContainer } from '@core/workspace/models/workspace';
import { WorkspaceSwitcherComponent } from '@core/workspace/components/workspace-switcher/workspace-switcher.component';
import { ModeManagerService } from '@core/mode/services/mode-manager.service';
import { ModeSwitcherComponent } from '@core/mode/components/mode-switcher/mode-switcher.component';
import { OverlaySwitcherComponent } from '@core/domains/modeling/components/overlay-switcher/overlay-switcher.component';

@Component({
  selector: 'app-viewport-workspace',
  standalone: true,
  imports: [
    CommonModule,
    BaseWorkspaceComponent,
    ThreeCanvasComponent,
    ToolShelfComponent,
    ViewportShadingComponent,
    WorkspaceSwitcherComponent,
    ModeSwitcherComponent,
    OverlaySwitcherComponent,
  ],
  templateUrl: './viewport-workspace.component.html',
})
export class ViewportWorkspaceComponent {
  constructor(
    @Inject('container')
    public container: WorkspaceContainer,
    public modeManager: ModeManagerService,
  ) {}
}
