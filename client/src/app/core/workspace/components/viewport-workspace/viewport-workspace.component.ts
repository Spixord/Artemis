import { ChangeDetectionStrategy, Component, inject, input, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ViewportIdService } from '@core/workspace/services/viewport-id.service';
import { WorkspaceContainer } from '@core/workspace/models/workspace';
import { BaseWorkspaceComponent } from '@core/workspace/components/base-workspace/base-workspace.component';
import { WorkspaceSwitcherComponent } from '@core/workspace/components/workspace-switcher/workspace-switcher.component';
import { ModeSwitcherComponent } from '@core/mode/components/mode-switcher/mode-switcher.component';
import { OverlaySwitcherComponent } from '@core/domains/modeling/components/overlay-switcher/overlay-switcher.component';
import { ViewportShadingComponent } from '@components/viewport-shading/viewport-shading.component';
import { ThreeCanvasComponent } from '@components/three-canvas/three-canvas.component';
import { ToolShelfComponent } from '@components/tool-shelf/tool-shelf.component';
import { DomainInitializerService } from '@core/domains/node-graph/services/domain-initializer.service';
import { OverlayControllerService } from '@core/domains/modeling/services/overlay/overlay-controller.service';
import { EditModeControllerService } from '@core/mode/services/edit-mode-controller.service';
import { provideEditModeOperations } from '@core/mode/types/edit-mode.providers';
import { provideTools } from '@core/tools/types/tools.providers';
import { provideModelingDomain } from '@core/domains/modeling/providers/modeling-domain.providers';
import { provideNodeGraph } from '@core/domains/node-graph/providers/node-graph.providers';
import { provideMaterialXDomain } from '@core/domains/materialx/providers/materialx-domain.providers';
import { GraphSessionService } from '@core/domains/node-graph/services/graph-session.service';
import { SHARED_GRAPH_SESSION } from '@core/workspace/types/shared-graph-session.token';
import { TOOL_SURFACE } from '@core/tools/types/tool-surface.token';

@Component({
    changeDetection: ChangeDetectionStrategy.OnPush,
    selector: 'artemis-viewport-workspace',
    standalone: true,
    providers: [
        OverlayControllerService,
        EditModeControllerService,

        ...provideTools(),
        { provide: TOOL_SURFACE, useValue: 'viewport' },
        ...provideNodeGraph(),
        ...provideModelingDomain(),
        ...provideMaterialXDomain(),
        ...provideEditModeOperations(),
        {
            provide: GraphSessionService,
            useFactory: (shared: GraphSessionService | null) => {
                if (!shared) {
                    throw new Error('[ViewportWorkspace] Missing shared GraphSessionService from workspace container');
                }
                return shared;
            },
            deps: [SHARED_GRAPH_SESSION],
        },
    ],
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
export class ViewportWorkspaceComponent implements OnInit {
    private readonly domainInitializerService = inject(DomainInitializerService);
    private readonly editModeControllerService = inject(EditModeControllerService);

    readonly container = input.required<WorkspaceContainer>();
    readonly active = input<boolean>(false);
    readonly viewportId = input<number>(ViewportIdService.NONE);

    ngOnInit(): void {
        this.editModeControllerService.setViewportId(this.viewportId());
        this.domainInitializerService.initialize(['Geometry', 'Modeling']);
    }
}
