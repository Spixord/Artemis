import { inject, Injectable } from '@angular/core';
import { GraphCoreService } from '@core/domains/node-graph/services/graph-core.service';
import { TapeExecutorService } from '@core/domains/node-graph/services/tape-executor.service';

@Injectable({ providedIn: 'root' })
export class ModelingGraphBootstrapService {
    private readonly graphCoreService = inject(GraphCoreService);
    private readonly tapeExecutorService = inject(TapeExecutorService);

    private readonly NODES = {
        SOURCE_PROXY: 'Source',
    };

    async openObjectModelGraph(sourceNodeId: number): Promise<boolean> {
        const sourceNode = this.graphCoreService.currentGraph.nodes.get(sourceNodeId);
        if (!sourceNode) {
            return false;
        }

        this.graphCoreService.enterModelingGraph(String(sourceNode.uuid));
        const restored = this.graphCoreService.getCachedDisplayNodeForGraph();
        this.tapeExecutorService.setDisplayNode(restored);

        this.ensureBaseStructure(sourceNodeId);

        return true;
    }

    private ensureBaseStructure(sourceNodeId: number): void {
        const graph = this.graphCoreService.currentGraph;
        if (graph.nodes.size > 0) {
            return;
        }

        const sourceDef = this.graphCoreService.findNodeDefByName('Modeling', this.NODES.SOURCE_PROXY);
        if (!sourceDef) {
            console.error('[Bootstrap] Failed to find required Modeling nodes in Registry');
            return;
        }

        const attributes = {
            sourceNodeId: sourceNodeId,
        };

        this.graphCoreService.createGeometryNode(sourceDef.id, { x: 50, y: 50 }, attributes);
    }
}
