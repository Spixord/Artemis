import { ChangeDetectionStrategy, Component, inject, input, OnInit } from '@angular/core';
import { WorkspaceContainer } from '@core/workspace/models/workspace';
import { DomainRegistryService } from '@core/domains/node-graph/services/domain-registry.service';
import { GeometryNodeEditorComponent } from '@core/domains/geometry/components/geometry-node-editor.component';
import { BaseWorkspaceComponent } from '@core/workspace/components/base-workspace/base-workspace.component';
import { DomainInitializerService } from '@core/domains/node-graph/services/domain-initializer.service';
import { GeometryDomainConfigService } from '@core/domains/geometry/services/geometry-domain-config.service';
import { provideModelingDomain } from '@core/domains/modeling/providers/modeling-domain.providers';
import { provideNodeGraph } from '@core/domains/node-graph/providers/node-graph.providers';
import { provideMaterialXDomain } from '@core/domains/materialx/providers/materialx-domain.providers';
import { GraphSessionService } from '@core/domains/node-graph/services/graph-session.service';
import { SHARED_GRAPH_SESSION } from '@core/workspace/types/shared-graph-session.token';
import { provideNodeGraphOperations } from '@core/domains/node-graph/providers/node-graph-tools.providers';
import { TOOL_SURFACE } from '@core/tools/types/tool-surface.token';
import { provideTools } from '@core/tools/types/tools.providers';
import { VisibilityService } from '@services/visibility-service';
import { ShortcutScopeDirective } from '@core/tools/shortcuts/directives/shortcut-scope.directive';
import { ToolShelfComponent } from '@components/tool-shelf/tool-shelf.component';
import { SidePanelComponent } from '@core/workspace/panels/components/side-panel.component';
import { PANEL_IDS } from '@core/workspace/panels/types/panel.types';

@Component({
    changeDetection: ChangeDetectionStrategy.OnPush,
    selector: 'artemis-node-graph-workspace',
    standalone: true,
    providers: [
        GeometryDomainConfigService,
        VisibilityService,
        ...provideTools(),
        ...provideNodeGraph(),
        ...provideNodeGraphOperations(),
        { provide: TOOL_SURFACE, useValue: 'node-graph' },
        ...provideModelingDomain(),
        ...provideMaterialXDomain(),
        {
            provide: GraphSessionService,
            useFactory: (shared: GraphSessionService | null): GraphSessionService =>
                shared ?? new GraphSessionService(),
            deps: [SHARED_GRAPH_SESSION],
        },
    ],
    imports: [
        GeometryNodeEditorComponent,
        BaseWorkspaceComponent,
        ShortcutScopeDirective,
        ToolShelfComponent,
        SidePanelComponent,
    ],
    templateUrl: './node-graph-workspace.component.html',
})
export class NodeGraphWorkspaceComponent implements OnInit {
    private readonly domainRegistryService = inject(DomainRegistryService);
    private readonly domainInitializerService = inject(DomainInitializerService);

    protected readonly container = input.required<WorkspaceContainer>();
    readonly active = input<boolean>(false);
    readonly tabId = input<string>();

    protected readonly panels = PANEL_IDS;

    readonly currentDomain = this.domainRegistryService.currentDomain;

    ngOnInit(): void {
        this.domainInitializerService.initialize(['Geometry', 'Modeling']);
    }
}
