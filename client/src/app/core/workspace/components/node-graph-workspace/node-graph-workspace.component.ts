import { ChangeDetectionStrategy, Component, inject, input, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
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
import { OcctWasmApiService } from '@app/plugins/cad/services/occt-wasm-api.service';
import { WorkspaceSwitcherComponent } from '@core/workspace/components/workspace-switcher/workspace-switcher.component';
import { provideNodeGraphOperations } from '@core/domains/node-graph/providers/node-graph-tools.providers';
import { TOOL_SURFACE } from '@core/tools/types/tool-surface.token';
import { provideTools } from '@core/tools/types/tools.providers';

@Component({
    changeDetection: ChangeDetectionStrategy.OnPush,
    selector: 'artemis-node-graph-workspace',
    standalone: true,
    providers: [
        GeometryDomainConfigService,
        OcctWasmApiService,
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
    imports: [CommonModule, GeometryNodeEditorComponent, BaseWorkspaceComponent],
    templateUrl: './node-graph-workspace.component.html',
})
export class NodeGraphWorkspaceComponent implements OnInit {
    private readonly domainRegistryService = inject(DomainRegistryService);
    private readonly domainInitializerService = inject(DomainInitializerService);

    protected readonly container = input.required<WorkspaceContainer>();
    readonly active = input<boolean>(false);

    readonly currentDomain = this.domainRegistryService.currentDomain;

    async ngOnInit(): Promise<void> {
        await this.initializeGeometry();
    }

    private async initializeGeometry(): Promise<void> {
        this.domainInitializerService.initialize(['Geometry', 'Modeling']);
        console.log('[NodeGraphWorkspace] Initialized');
    }
}
