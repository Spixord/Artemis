import { inject, Injectable } from '@angular/core';
import { NodeGraph } from '@core/domains/node-graph/types/node-graph.types';
import { GraphSessionService } from '@core/domains/node-graph/services/graph-session.service';

@Injectable({
    providedIn: 'root',
})
export class GraphModelService {
    private readonly graphSessionService = inject(GraphSessionService);

    get currentGraph(): NodeGraph {
        return this.graphSessionService.currentGraph;
    }

    get currentObjectUuid(): string | null {
        return this.graphSessionService.currentObjectUuid();
    }
}
