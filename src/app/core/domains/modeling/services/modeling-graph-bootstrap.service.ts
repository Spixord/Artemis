import { GraphCoreService } from '@core/domains/node-graph/services/graph-core.service';
import { inject, Injectable } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class ModelingGraphBootstrapService {
  private readonly graphCoreService = inject(GraphCoreService);

  openObjectModelGraph(sourceNodeId: number, objectUuid: string): void {
    const sourceNode = this.graphCoreService.currentGraph.nodes.get(sourceNodeId);
    if (!sourceNode) {
      return;
    }

    this.graphCoreService.enterModelingGraph(String(sourceNodeId));

    this.graphCoreService.ensureModelingRootNode(objectUuid, sourceNode);
  }
}
