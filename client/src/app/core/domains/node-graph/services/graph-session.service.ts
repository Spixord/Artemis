import { computed, inject, Injectable, signal } from '@angular/core';

import { GraphCoreService } from './graph-core.service';
import {
    GraphNode,
    NodeConnection,
    NodeGraph,
    NodeGraphType,
    NodePosition,
} from '@core/domains/node-graph/types/node-graph.types';

type GraphStackEntry = {
    objectUuid: string | null;
};

@Injectable()
export class GraphSessionService {
    private readonly graphCoreService = inject(GraphCoreService);

    private readonly _currentDomain = signal<NodeGraphType>('Geometry');
    readonly currentDomain = this._currentDomain.asReadonly();

    private readonly _currentObjectUuid = signal<string | null>(null);
    readonly currentObjectUuid = this._currentObjectUuid.asReadonly();

    private readonly _lastCreatedNodeId = signal<number | null>(null);
    readonly lastCreatedNodeId = this._lastCreatedNodeId.asReadonly();

    private readonly stack: GraphStackEntry[] = [];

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

    switchDomain(domain: NodeGraphType): void {
        this._currentDomain.set(domain);
        this.stack.length = 0;

        if (domain === 'Geometry') {
            this._currentObjectUuid.set(this.graphCoreService.GLOBAL_GEOMETRY_ID);
            this.graphCoreService.ensureGraph('Geometry', this.graphCoreService.GLOBAL_GEOMETRY_ID, 'Geometry Graph');
        } else {
            this._currentObjectUuid.set(null);
        }
    }

    initializeGeometryGraph(): void {
        this._currentDomain.set('Geometry');
        this.stack.length = 0;

        const objectUuid = this.graphCoreService.GLOBAL_GEOMETRY_ID;

        this.graphCoreService.ensureGraph('Geometry', objectUuid, 'Geometry Graph');

        this._currentObjectUuid.set(objectUuid);
    }

    switchToObjectGraph(objectUuid: string): void {
        if (!objectUuid) {
            this._currentObjectUuid.set(null);
            return;
        }

        this.stack.length = 0;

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
        const graph = this.currentGraph;
        const node = graph.nodes.get(nodeId);

        if (!node || node.category !== 'nodegraph') {
            return false;
        }

        const parentUuid = this._currentObjectUuid();

        this.stack.push({
            objectUuid: parentUuid,
        });

        const subgraphUuid = `${nodeId}_subgraph`;

        this.graphCoreService.ensureGraph(this._currentDomain(), subgraphUuid, `Subgraph - ${node.name}`);

        this._currentObjectUuid.set(subgraphUuid);

        return true;
    }

    populateSubgraph(nodes: GraphNode[], connections: NodeConnection[]): void {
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
        const previous = this.stack.pop();

        if (!previous) {
            return false;
        }

        this._currentObjectUuid.set(previous.objectUuid);

        return true;
    }

    get isInSubgraph(): boolean {
        return this.stack.length > 0;
    }

    getParentGraph(): NodeGraph | null {
        const parent = this.stack[this.stack.length - 1];

        if (!parent?.objectUuid) {
            return null;
        }

        return this.graphCoreService.getGraphForObject(this.currentDomain(), parent.objectUuid) ?? null;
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

    createNode(nodeDefId: number, position: NodePosition, attributes: Record<string, any> = {}): GraphNode {
        const domain = this.currentDomain();

        const objectUuid = this.currentObjectUuid();

        if (!objectUuid) {
            throw new Error(`[GraphSessionService] Cannot create node without an active graph`);
        }

        const node = this.graphCoreService.createNode(domain, nodeDefId, position, attributes);

        this.graphCoreService.addNodeToGraph(domain, objectUuid, node);

        this._lastCreatedNodeId.set(node.nodeId);

        return node;
    }

    addNode(node: GraphNode): void {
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

    addConnection(connection: NodeConnection): void {
        this.graphCoreService.addConnectionToGraph(this._currentDomain(), this._currentObjectUuid(), connection);
    }

    removeConnection(connectionId: number): void {
        this.graphCoreService.removeConnectionFromGraph(this._currentDomain(), this._currentObjectUuid(), connectionId);
    }

    updateNode(nodeId: number, node: GraphNode): boolean {
        return this.graphCoreService.updateNodeInGraph(this._currentDomain(), this._currentObjectUuid(), nodeId, node);
    }
}
