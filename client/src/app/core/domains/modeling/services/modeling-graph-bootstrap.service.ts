import { inject, Injectable } from '@angular/core';
import { GraphCoreService } from '@core/domains/node-graph/services/graph-core.service';
import { TapeExecutorService } from '@core/domains/node-graph/services/tape-executor.service';
import { GraphSessionService } from '@core/domains/node-graph/services/graph-session.service';

@Injectable()
export class ModelingGraphBootstrapService {
    private readonly graphCoreService = inject(GraphCoreService);
    private readonly graphSessionService = inject(GraphSessionService);
    private readonly tapeExecutorService = inject(TapeExecutorService);

    private readonly NODES = {
        SOURCE_PROXY: 'Source',
    };

    async openObjectModelGraph(sourceNodeId: number): Promise<boolean> {
        const sourceNode = this.graphCoreService.findNodeById('Geometry', sourceNodeId);

        if (!sourceNode) {
            return false;
        }

        this.graphSessionService.enterModelingGraph(String(sourceNode.uuid));

        const createdNodeId = this.ensureBaseStructure(sourceNodeId);
        if (createdNodeId !== null && this.graphSessionService.currentGraph.displayNodeId === null) {
            this.tapeExecutorService.setDisplayNode(createdNodeId);
        }

        return true;
    }

    private ensureBaseStructure(sourceNodeId: number): number | null {
        const graph = this.graphSessionService.currentGraph;
        if (graph.nodes.size > 0) {
            return null;
        }

        const sourceDef = this.graphCoreService.findNodeDefByName('Modeling', this.NODES.SOURCE_PROXY);
        if (!sourceDef) {
            console.error('[Bootstrap] Failed to find required Modeling nodes in Registry');
            return null;
        }

        const node = this.graphSessionService.createNode(sourceDef.id, { x: 50, y: 50 }, { sourceNodeId });
        return node.nodeId;
    }
}
