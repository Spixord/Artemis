import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import {
  GraphNode,
  NodeConnection,
  NodeGraph,
  NodeGraphType,
  NodePosition,
} from '@core/domains/node-graph/types/node-graph.types';

@Injectable({
  providedIn: 'root',
})
export class GraphCoreService {
  private domainGraphsMap = new Map<NodeGraphType, Map<string, NodeGraph>>();
  private domainStackMap = new Map<NodeGraphType, { objectUuid: string | null; graph: NodeGraph }[]>();

  private currentDomain: NodeGraphType = 'Geometry';
  currentObjectUuid: string | null = null;
  private graphSubject = new BehaviorSubject<NodeGraph>(this.createEmptyGraph());
  readonly GLOBAL_GEOMETRY_ID = 'GLOBAL_GEOMETRY_INSTANCE';

  graph$ = this.graphSubject.asObservable();

  get currentGraph(): NodeGraph {
    return this.graphSubject.value;
  }

  private getDomainGraphsMap(domain: NodeGraphType): Map<string, NodeGraph> {
    if (!this.domainGraphsMap.has(domain)) {
      this.domainGraphsMap.set(domain, new Map());
    }
    return this.domainGraphsMap.get(domain)!;
  }

  private getDomainStack(domain: NodeGraphType): { objectUuid: string | null; graph: NodeGraph }[] {
    if (!this.domainStackMap.has(domain)) {
      this.domainStackMap.set(domain, []);
    }
    return this.domainStackMap.get(domain)!;
  }

  getGraphsForDomain(domain: NodeGraphType): Map<string, NodeGraph> {
    return this.getDomainGraphsMap(domain);
  }

  getGraphForObject(domain: NodeGraphType, objectUuid: string): NodeGraph | undefined {
    const map = this.getDomainGraphsMap(domain);
    return map.get(objectUuid);
  }

  saveGraphForObject(domain: NodeGraphType, objectUuid: string, graph: NodeGraph): void {
    const map = this.getDomainGraphsMap(domain);
    map.set(objectUuid, graph);
    // if we are currently editing that object, update graphSubject
    if (this.currentObjectUuid === objectUuid && this.currentDomain === domain) {
      this.graphSubject.next(graph);
    }
  }

  switchDomain(domain: NodeGraphType): void {
    if (this.currentObjectUuid) {
      const graphsMap = this.getDomainGraphsMap(this.currentDomain);
      graphsMap.set(this.currentObjectUuid, this.graphSubject.value);
    }

    this.currentDomain = domain;

    if (domain === 'Geometry') {
      this.initializeGeometryGraph();
    } else {
      this.currentObjectUuid = null;
      this.graphSubject.next(this.createEmptyGraph());
    }
  }

  initializeGeometryGraph(): void {
    this.currentObjectUuid = this.GLOBAL_GEOMETRY_ID;
    const graphsMap = this.getDomainGraphsMap('Geometry');

    if (!graphsMap.has(this.GLOBAL_GEOMETRY_ID)) {
      const globalGraph: NodeGraph = {
        id: this.GLOBAL_GEOMETRY_ID,
        name: 'Geometry Graph',
        type: 'Geometry',
        nodes: new Map(),
        connections: new Map(),
        selectedNodes: new Set(),
        selectedConnections: new Set(),
      };
      graphsMap.set(this.GLOBAL_GEOMETRY_ID, globalGraph);
    }

    this.graphSubject.next(graphsMap.get(this.GLOBAL_GEOMETRY_ID)!);
  }

  private createEmptyGraph(): NodeGraph {
    return {
      id: 'empty',
      name: 'No Object Selected',
      type: this.currentDomain,
      nodes: new Map(),
      connections: new Map(),
      selectedNodes: new Set(),
      selectedConnections: new Set(),
    };
  }

  getParentGraph(): NodeGraph | null {
    const stack = this.getDomainStack(this.currentDomain);
    if (stack.length === 0) {
      return null;
    }
    return stack[0].graph;
  }

  enterSubgraph(nodeId: string): boolean {
    const currentGraph = this.currentGraph;
    const node = currentGraph.nodes.get(nodeId);

    if (!node || node.category !== 'nodegraph') {
      return false;
    }

    const stack = this.getDomainStack(this.currentDomain);
    stack.push({
      objectUuid: this.currentObjectUuid,
      graph: currentGraph,
    });

    // Create empty subgraph
    const subgraph: NodeGraph = {
      id: `${nodeId}_subgraph`,
      name: `Subgraph - ${node.name}`,
      type: this.currentDomain,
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
  populateSubgraph(nodes: GraphNode[], connections: NodeConnection[]): void {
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

  exitSubgraph(): boolean {
    const stack = this.getDomainStack(this.currentDomain);
    if (stack.length === 0) {
      return false;
    }

    // Pop previous state from domain-specific stack
    const previousState = stack.pop()!;
    this.currentObjectUuid = previousState.objectUuid;
    this.graphSubject.next(previousState.graph);
    return true;
  }

  get isInSubgraph(): boolean {
    const stack = this.getDomainStack(this.currentDomain);
    return stack.length > 0;
  }

  switchToObjectGraph(objectUuid: string): void {
    if (this.currentDomain === 'Geometry') {
      console.warn(
        '[GraphCoreService] switchToObjectGraph called for Geometry domain — ignored. ' +
          'Geometry uses a single global graph. Use initializeGeometryGraph() instead.',
      );
      return;
    }

    const stack = this.getDomainStack(this.currentDomain);
    stack.length = 0;

    // Save the current graph before switching
    if (this.currentObjectUuid) {
      const graphsMap = this.getDomainGraphsMap(this.currentDomain);
      graphsMap.set(this.currentObjectUuid, this.graphSubject.value);
    }

    this.currentObjectUuid = objectUuid || 'default';

    const graphsMap = this.getDomainGraphsMap(this.currentDomain);
    const objectGraph = graphsMap.get(this.currentObjectUuid) ?? {
      id: this.currentObjectUuid,
      name: `nodegraph - ${this.currentObjectUuid.substring(0, 8)}`,
      type: this.currentDomain,
      nodes: new Map(),
      connections: new Map(),
      selectedNodes: new Set(),
      selectedConnections: new Set(),
    };

    this.graphSubject.next(objectGraph);
  }

  clearObjectGraph(): void {
    if (this.currentDomain === 'Geometry') {
      return;
    }

    this.currentObjectUuid = null;
    this.graphSubject.next(this.createEmptyGraph());
  }

  addNode(node: GraphNode): void {
    const graph = this.currentGraph;

    if (this.currentObjectUuid) {
      const graphsMap = this.getDomainGraphsMap(this.currentDomain);
      if (!graphsMap.has(this.currentObjectUuid)) {
        graphsMap.set(this.currentObjectUuid, graph);
      }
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

  generateNodeId(): string {
    return this.generateId();
  }

  generateConnectionId(): string {
    return this.generateId();
  }

  extractDefaultFromPort(port: any): any {
    if (!port || port.default === undefined || port.default === null) {
      return null;
    }

    const d = port.default;
    if (typeof d === 'object') {
      if ('Float' in d) {
        return Number(d.Float);
      }
      if ('Int' in d) {
        return Number(d.Int);
      }
      if ('Bool' in d) {
        return Boolean(d.Bool);
      }
      if ('Vec3' in d && Array.isArray(d.Vec3)) {
        return d.Vec3.map(Number);
      }
      if ('kind' in d && 'value' in d) {
        return d.value;
      }
    }
    // fallback
    return d;
  }
}
