import { ChangeDetectionStrategy, Component, inject, input, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { WorkspaceContainer } from '@core/workspace/models/workspace';
import { DomainRegistryService } from '@core/domains/node-graph/services/domain-registry.service';
import { GeometryNodeEditorComponent } from '@core/domains/geometry/components/geometry-node-editor.component';
import { BaseWorkspaceComponent } from '@core/workspace/components/base-workspace/base-workspace.component';
import { DomainInitializerService } from '@core/domains/node-graph/services/domain-initializer.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-node-graph-workspace',
  standalone: true,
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
    this.domainInitializerService.initialize();
    console.log('[NodeGraphWorkspace] Initialized');
  }
}
