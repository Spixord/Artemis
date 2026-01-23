import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import {
  GraphNode,
  NodeConnection,
  NodeGraph,
  NodePosition,
} from '@core/domains/node-graph/types/node-graph.types';

@Injectable({
  providedIn: 'root',
})
export class GraphCoreService {
  private graphsMap = new Map<string, NodeGraph>();
  private graphStack: Array<{ objectUuid: string | null; graph: NodeGraph }> =
    [];
  public currentObjectUuid: string | null = null;
  private graphSubject = new BehaviorSubject<NodeGraph>(
    this.createEmptyGraph(),
  );

  public graph$ = this.graphSubject.asObservable();

  constructor() {}

  get currentGraph(): NodeGraph {
    return this.graphSubject.value;
  }

  private createEmptyGraph(): NodeGraph {
    return {
      id: 'empty',
      name: 'No Object Selected',
      type: 'Material',
      nodes: new Map(),
      connections: new Map(),
      selectedNodes: new Set(),
      selectedConnections: new Set(),
    };
  }

  public enterSubgraph(nodeId: string): boolean {
    const currentGraph = this.currentGraph;
    const node = currentGraph.nodes.get(nodeId);

    if (!node || node.category !== 'nodegraph') {
      return false;
    }

    // Push current state onto stack
    this.graphStack.push({
      objectUuid: this.currentObjectUuid,
      graph: currentGraph,
    });

    // Create empty subgraph
    const subgraph: NodeGraph = {
      id: `${nodeId}_subgraph`,
      name: `Subgraph - ${node.name}`,
      type: 'Material',
      nodes: new Map(),
      connections: new Map(),
      selectedNodes: new Set(),
      selectedConnections: new Set(),
    };

    this.graphSubject.next(subgraph);
    this.currentObjectUuid = `${nodeId}_subgraph`;
    return true;
  }

  // Add method to populate subgraph after creation
  public populateSubgraph(
    nodes: GraphNode[],
    connections: NodeConnection[],
  ): void {
    const graph = this.currentGraph;

    // Clear and populate nodes
    graph.nodes.clear();
    nodes.forEach((node) => {
      graph.nodes.set(node.id, node);
    });

    // Clear and populate connections
    graph.connections.clear();
    connections.forEach((connection) => {
      graph.connections.set(connection.id, connection);
    });

    this.graphSubject.next(graph);
  }

  public exitSubgraph(): boolean {
    if (this.graphStack.length === 0) {
      return false;
    }

    // Pop previous state from stack
    const previousState = this.graphStack.pop()!;
    this.currentObjectUuid = previousState.objectUuid;
    this.graphSubject.next(previousState.graph);
    return true;
  }

  public get isInSubgraph(): boolean {
    return this.graphStack.length > 0;
  }

  public switchToObjectGraph(objectUuid: string): void {
    this.graphStack = [];

    // Save current graph state if there was one
    if (this.currentObjectUuid) {
      this.graphsMap.set(this.currentObjectUuid, this.graphSubject.value);
    }

    this.currentObjectUuid = objectUuid;

    // Load existing graph or show empty state for this object
    const objectGraph = this.graphsMap.get(objectUuid) || {
      id: objectUuid,
      name: `nodegraph - ${objectUuid.substring(0, 8)}`,
      type: 'Material',
      nodes: new Map(),
      connections: new Map(),
      selectedNodes: new Set(),
      selectedConnections: new Set(),
    };

    this.graphSubject.next(objectGraph);
  }

  public clearObjectGraph(): void {
    this.currentObjectUuid = null;
    this.graphSubject.next(this.createEmptyGraph());
  }

  addNode(node: GraphNode): void {
    const graph = this.currentGraph;

    if (this.currentObjectUuid && !this.graphsMap.has(this.currentObjectUuid)) {
      this.graphsMap.set(this.currentObjectUuid, graph);
    }

    graph.nodes.set(node.id, node);
    this.graphSubject.next(graph);
  }

  removeNode(nodeId: string): void {
    const graph = this.currentGraph;
    graph.nodes.delete(nodeId);
    graph.selectedNodes.delete(nodeId);
    this.graphSubject.next(graph);
  }

  addConnection(connection: NodeConnection): void {
    const graph = this.currentGraph;
    graph.connections.set(connection.id, connection);
    this.graphSubject.next(graph);
  }

  removeConnection(connectionId: string): void {
    const graph = this.currentGraph;
    graph.connections.delete(connectionId);
    this.graphSubject.next(graph);
  }

  updateNodePosition(nodeId: string, position: NodePosition): void {
    const graph = this.currentGraph;
    const node = graph.nodes.get(nodeId);
    if (node) {
      node.position = position;
      this.graphSubject.next(graph);
    }
  }

  updateNodeInputValue(nodeId: string, inputName: string, value: any): void {
    const graph = this.currentGraph;
    const node = graph.nodes.get(nodeId);
    if (node) {
      const input = node.inputs.find((inp) => inp.name === inputName);
      if (input) {
        input.value = value;
        this.graphSubject.next(graph);
      }
    }
  }

  selectNode(nodeId: string, addToSelection = false): void {
    const graph = this.currentGraph;
    if (!addToSelection) {
      graph.selectedNodes.clear();
      graph.selectedConnections.clear();
    }
    graph.selectedNodes.add(nodeId);
    this.graphSubject.next(graph);
  }

  private generateId(): string {
    return crypto.randomUUID().replace(/-/g, '_');
  }

  public generateNodeId(): string {
    return this.generateId();
  }

  public generateConnectionId(): string {
    return this.generateId();
  }
}
