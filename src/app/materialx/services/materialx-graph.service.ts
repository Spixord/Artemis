import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import {
  MaterialXGraph,
  MaterialXNode,
  MaterialXConnection,
} from '@app/materialx/interfaces/materialx.types';

@Injectable({
  providedIn: 'root',
})
export class MaterialXGraphService {
  private activeGraphSubject = new BehaviorSubject<MaterialXGraph | null>(null);
  private selectedNodesSubject = new BehaviorSubject<string[]>([]);

  activeGraph$ = this.activeGraphSubject.asObservable();
  selectedNodes$ = this.selectedNodesSubject.asObservable();

  constructor() {}

  setActiveGraph(graph: MaterialXGraph): void {
    this.activeGraphSubject.next(graph);
    this.selectedNodesSubject.next([]);
  }

  addNode(node: MaterialXNode): void {
    const graph = this.activeGraphSubject.value;
    if (!graph) return;

    const updatedGraph = {
      ...graph,
      nodes: [...graph.nodes, node],
    };

    this.activeGraphSubject.next(updatedGraph);
  }

  removeNode(nodeId: string): void {
    const graph = this.activeGraphSubject.value;
    if (!graph) return;

    const updatedGraph = {
      ...graph,
      nodes: graph.nodes.filter((n) => n.id !== nodeId),
      connections: graph.connections.filter(
        (c) => c.sourceNodeId !== nodeId && c.targetNodeId !== nodeId,
      ),
    };

    this.activeGraphSubject.next(updatedGraph);
  }

  updateNode(nodeId: string, updates: Partial<MaterialXNode>): void {
    const graph = this.activeGraphSubject.value;
    if (!graph) return;

    const nodeIndex = graph.nodes.findIndex((n) => n.id === nodeId);
    if (nodeIndex === -1) return;

    const updatedNodes = [...graph.nodes];
    updatedNodes[nodeIndex] = { ...updatedNodes[nodeIndex], ...updates };

    const updatedGraph = { ...graph, nodes: updatedNodes };
    this.activeGraphSubject.next(updatedGraph);
  }

  addConnection(connection: MaterialXConnection): boolean {
    const graph = this.activeGraphSubject.value;
    if (!graph) return false;

    // Validate connection
    if (!this.isValidConnection(connection, graph)) {
      return false;
    }

    const updatedGraph = {
      ...graph,
      connections: [...graph.connections, connection],
    };

    this.activeGraphSubject.next(updatedGraph);
    return true;
  }

  removeConnection(connectionId: string): void {
    const graph = this.activeGraphSubject.value;
    if (!graph) return;

    const updatedGraph = {
      ...graph,
      connections: graph.connections.filter((c) => c.id !== connectionId),
    };

    this.activeGraphSubject.next(updatedGraph);
  }

  selectNodes(nodeIds: string[]): void {
    this.selectedNodesSubject.next(nodeIds);
  }

  generateNodeId(): string {
    return `node_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  generateConnectionId(): string {
    return `conn_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  private isValidConnection(
    connection: MaterialXConnection,
    graph: MaterialXGraph,
  ): boolean {
    const sourceNode = graph.nodes.find(
      (n) => n.id === connection.sourceNodeId,
    );
    const targetNode = graph.nodes.find(
      (n) => n.id === connection.targetNodeId,
    );

    if (!sourceNode || !targetNode) return false;

    // Check if outputs/inputs exist
    const sourceOutput = sourceNode.outputs[connection.sourceOutput];
    const targetInput = targetNode.inputs[connection.targetInput];

    if (!sourceOutput || !targetInput) return false;

    // Check for type compatibility (simplified)
    // In a full implementation, you'd have more sophisticated type checking
    return true;
  }
}
