import { computed, inject, Injectable, signal } from '@angular/core';

import { GraphCoreService } from './graph-core.service';
import {
    Node,
    NodeConnection,
    NodeGraph,
    NodeGraphDomain,
    NodePosition,
} from '@core/domains/node-graph/types/node-graph.types';
import { NodeDrillDownService } from '@core/domains/node-graph/services/node-drilldown.service';

@Injectable()
export class GraphSessionService {
    private readonly graphCoreService = inject(GraphCoreService);
    private readonly nodeDrillDownService = inject(NodeDrillDownService);

    private readonly _currentDomain = signal<NodeGraphDomain>('Geometry');
    readonly currentDomain = this._currentDomain.asReadonly();

    private readonly _currentObjectUuid = signal<string | null>(null);
    readonly currentObjectUuid = this._currentObjectUuid.asReadonly();

    private readonly _lastCreatedNodeId = signal<number | null>(null);
    readonly lastCreatedNodeId = this._lastCreatedNodeId.asReadonly();

    readonly graph = computed<NodeGraph>(() => {
        const domain = this._currentDomain();
        const objectUuid = this._currentObjectUuid();

        if (!objectUuid) {
            return this.graphCoreService.createEmptyGraph(domain);
        }

        // Dependency establishes a recomputation edge whenever
        // document content is changed.
        this.graphCoreService.documentVersion();

        return (
            this.graphCoreService.getGraphForObject(domain, objectUuid) ??
            this.graphCoreService.createEmptyGraph(domain)
        );
    });

    get currentGraph(): NodeGraph {
        return this.graph();
    }

    switchDomain(domain: NodeGraphDomain): void {
        this._currentDomain.set(domain);

        if (domain === 'Geometry') {
            this._currentObjectUuid.set(this.graphCoreService.GLOBAL_GEOMETRY_ID);
            this.graphCoreService.ensureGraph('Geometry', this.graphCoreService.GLOBAL_GEOMETRY_ID, 'Geometry Graph');
        } else {
            this._currentObjectUuid.set(null);
        }
    }

    initializeGeometryGraph(): void {
        this._currentDomain.set('Geometry');

        const objectUuid = this.graphCoreService.GLOBAL_GEOMETRY_ID;

        this.graphCoreService.ensureGraph('Geometry', objectUuid, 'Geometry Graph');

        this._currentObjectUuid.set(objectUuid);
    }

    switchToObjectGraph(objectUuid: string): void {
        if (!objectUuid) {
            this._currentObjectUuid.set(null);
            return;
        }

        this._currentObjectUuid.set(objectUuid);

        this.graphCoreService.ensureGraph(
            this._currentDomain(),
            objectUuid,
            `${this._currentDomain()} Graph - ${objectUuid.slice(0, 8)}`,
        );
    }

    enterModelingGraph(objectUuid: string): NodeGraph {
        this._currentDomain.set('Modeling');
        this.switchToObjectGraph(objectUuid);

        return this.currentGraph;
    }

    clearObjectGraph(): void {
        if (this._currentDomain() === 'Geometry') {
            return;
        }

        this._currentObjectUuid.set(null);
    }

    enterSubgraph(nodeId: number): boolean {
        const parentGraph = this.currentGraph;
        const node = parentGraph.nodes.get(nodeId);
        const parentUuid = this._currentObjectUuid();
        const domain = this._currentDomain();

        if (!node || node.category !== 'nodegraph' || !parentUuid) {
            return false;
        }

        const subgraphUuid = node.subgraphId ?? `${node.uuid}_subgraph`;

        const existingSubgraph = this.graphCoreService.getGraphForObject(domain, subgraphUuid);

        if (!existingSubgraph || !node.subgraphId) {
            this.graphCoreService.createSubgraphForNode(
                domain,
                parentUuid,
                node.uuid,
                subgraphUuid,
                `Subgraph - ${node.name}`,
            );
        }

        // Record the step only after subgraph creation succeeds.
        this.nodeDrillDownService.push({
            kind: 'subgraph',
            label: node.name,
            domain,
            nodeUuid: node.uuid,
            nodeId: node.nodeId,
            graphKey: subgraphUuid,
        });

        this._currentObjectUuid.set(subgraphUuid);

        return true;
    }

    groupSelectedIntoSubgraph(): Node | null {
        const objectUuid = this._currentObjectUuid();

        if (!objectUuid) {
            return null;
        }

        return this.graphCoreService.groupNodesIntoSubgraph(this._currentDomain(), objectUuid, [
            ...this.currentGraph.selectedNodes,
        ]);
    }

    populateSubgraph(nodes: Node[], connections: NodeConnection[]): void {
        const currentGraph = this.currentGraph;

        const nextGraph: NodeGraph = {
            ...currentGraph,
            nodes: new Map(nodes.map((node) => [node.nodeId, node])),
            connections: new Map(connections.map((connection) => [connection.connectionId, connection])),
            selectedNodes: new Set(),
            selectedConnections: new Set(),
        };

        this.graphCoreService.commitGraph(this.currentDomain(), this.currentObjectUuid(), nextGraph);
    }

    exitSubgraph(): boolean {
        if (this.nodeDrillDownService.current()?.kind !== 'subgraph') {
            return false;
        }

        this.nodeDrillDownService.pop();
        this.syncWithDrillDown();

        return true;
    }

    /** Opens the graph that the drill-down path currently points at. */
    syncWithDrillDown(): void {
        const entry = this.nodeDrillDownService.current();

        if (!entry) {
            this.switchDomain('Geometry');
            return;
        }

        if (entry.kind === 'object') {
            this.enterModelingGraph(entry.nodeUuid);
            return;
        }

        this._currentDomain.set(entry.domain);
        this._currentObjectUuid.set(entry.graphKey);
    }

    get isInSubgraph(): boolean {
        return this.nodeDrillDownService.current()?.kind === 'subgraph';
    }

    getParentGraph(): NodeGraph | null {
        const parentKey = this.currentGraph.parentGraphId;

        if (!parentKey) {
            return null;
        }

        return this.graphCoreService.getGraphForObject(this.currentDomain(), parentKey) ?? null;
    }

    setDisplayNode(nodeId: number | null): boolean {
        const uuid = this._currentObjectUuid();

        if (!uuid) {
            return false;
        }

        return this.graphCoreService.setDisplayNodeForGraph(this._currentDomain(), uuid, nodeId);
    }

    getDisplayNode(): number | null {
        return this.currentGraph.displayNodeId;
    }

    createNode(nodeDefId: number, position: NodePosition, attributes: Record<string, any> = {}): Node {
        const domain = this.currentDomain();

        const objectUuid = this.currentObjectUuid();

        if (!objectUuid) {
            throw new Error(`[GraphSessionService] Cannot create node without an active graph`);
        }

        const node = this.graphCoreService.createNode(domain, nodeDefId, position, attributes, 'object');

        this.graphCoreService.addNodeToGraph(domain, objectUuid, node);

        this._lastCreatedNodeId.set(node.nodeId);

        return node;
    }

    addNode(node: Node): void {
        this.graphCoreService.addNodeToGraph(this._currentDomain(), this._currentObjectUuid(), node);
    }

    removeNode(nodeId: number): void {
        this.graphCoreService.removeNodeFromGraph(this._currentDomain(), this._currentObjectUuid(), nodeId);
    }

    updateNodePosition(nodeId: number, position: NodePosition): void {
        this.graphCoreService.updateNodePositionInGraph(
            this._currentDomain(),
            this._currentObjectUuid(),
            nodeId,
            position,
        );
    }

    updateNodeInputValue(nodeId: number, inputName: string, value: any): boolean {
        return this.graphCoreService.updateNodeInputValueInGraph(
            this._currentDomain(),
            this._currentObjectUuid(),
            nodeId,
            inputName,
            value,
        );
    }

    selectNode(nodeId: number, addToSelection = false): void {
        this.graphCoreService.selectNodeInGraph(
            this._currentDomain(),
            this._currentObjectUuid(),
            nodeId,
            addToSelection,
        );
    }

    selectNodes(nodeIds: readonly number[], additive = false): boolean {
        return this.graphCoreService.selectNodesInGraph(
            this._currentDomain(),
            this._currentObjectUuid(),
            nodeIds,
            additive,
        );
    }

    clearSelection(): boolean {
        return this.graphCoreService.clearSelectionInGraph(this._currentDomain(), this._currentObjectUuid());
    }

    addConnection(connection: NodeConnection): void {
        this.graphCoreService.addConnectionToGraph(this._currentDomain(), this._currentObjectUuid(), connection);
    }

    removeConnection(connectionId: number): void {
        this.graphCoreService.removeConnectionFromGraph(this._currentDomain(), this._currentObjectUuid(), connectionId);
    }

    updateNode(nodeId: number, node: Node): boolean {
        return this.graphCoreService.updateNodeInGraph(this._currentDomain(), this._currentObjectUuid(), nodeId, node);
    }
}
