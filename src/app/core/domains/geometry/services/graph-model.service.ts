import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import {
  NodeGraph,
} from '@core/domains/node-graph/types/node-graph.types';
import { GraphCoreService } from '@core/domains/node-graph/services/graph-core.service';

@Injectable({
  providedIn: 'root',
})
export class GraphModelService {
  private readonly graphCoreService = inject(GraphCoreService);

  get graph$(): Observable<NodeGraph> {
    return this.graphCoreService.graph$;
  }

  get currentGraph(): NodeGraph {
    return this.graphCoreService.currentGraph;
  }

  get currentObjectUuid(): string | null {
    return this.graphCoreService.currentObjectUuid;
  }
}
