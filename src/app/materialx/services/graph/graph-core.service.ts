// graph-core.service.ts
import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import {
  GraphNode,
  NodeConnection,
  NodeGraph,
  NodePosition,
} from '@app/materialx/interfaces/materialx.types';

@Injectable({
  providedIn: 'root',
})
export class GraphCoreService {
  private graphsMap = new Map<string, NodeGraph>();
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
      nodes: new Map(),
      connections: new Map(),
      selectedNodes: new Set(),
      selectedConnections: new Set(),
    };
  }

  public switchToObjectGraph(objectUuid: string): void {
    // Save current graph state if there was one
    if (this.currentObjectUuid) {
      this.graphsMap.set(this.currentObjectUuid, this.graphSubject.value);
    }

    this.currentObjectUuid = objectUuid;

    // Load existing graph or show empty state for this object
    const objectGraph = this.graphsMap.get(objectUuid) || {
      id: objectUuid,
      name: `Material Graph - ${objectUuid.substring(0, 8)}`,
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
