import { ChangeDetectionStrategy, Component, inject, input, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { WorkspaceContainer } from '@core/workspace/models/workspace';
import { DomainRegistryService } from '@core/domains/node-graph/services/domain-registry.service';
import { WasmLoaderService } from '@core/domains/modeling/services/wasm-loader.service';
import { GeometryNodeEditorComponent } from '@core/domains/geometry/components/geometry-node-editor.component';
import { BaseWorkspaceComponent } from '@core/workspace/components/base-workspace/base-workspace.component';
import { GraphCoreService } from '@core/domains/node-graph/services/graph-core.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-node-graph-workspace',
  standalone: true,
  imports: [CommonModule, GeometryNodeEditorComponent, BaseWorkspaceComponent],
  templateUrl: './node-graph-workspace.component.html',
})
export class NodeGraphWorkspaceComponent implements OnInit {
  private readonly domainRegistry = inject(DomainRegistryService);
  private readonly wasmLoaderService = inject(WasmLoaderService);
  private readonly graphCoreService = inject(GraphCoreService);

  protected readonly container = input.required<WorkspaceContainer>();
  readonly active = input<boolean>(false);

  async ngOnInit(): Promise<void> {
    if (this.wasmLoaderService.isInitialized()) {
      await this.initializeGeometry();
    } else {
      console.warn('WASM not ready, waiting...');
    }
  }

  private async initializeGeometry(): Promise<void> {
    this.domainRegistry.switchDomain('Geometry');
    this.graphCoreService.initializeGeometryGraph();

    console.log('[NodeGraphWorkspace] Initialized');
  }
}
