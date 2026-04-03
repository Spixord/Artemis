import { inject, Injectable, signal } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import {
  CategorySchema,
  DomainSchema,
  GraphNode,
  NodeConnection,
  NodeGraph,
  NodeGraphType,
  NodeInput,
  NodeOutput,
  NodePosition,
  WasmNodeDef,
  WasmSchema,
} from '@core/domains/node-graph/types/node-graph.types';
import { WasmLoaderService } from '@services/core/wasm-loader.service';

@Injectable({
  providedIn: 'root',
})
export class GraphCoreService {
  private domainGraphsMap = new Map<NodeGraphType, Map<string, NodeGraph>>();
  private domainStackMap = new Map<NodeGraphType, { objectUuid: string | null; graph: NodeGraph }[]>();

  private readonly _currentDomain = signal<NodeGraphType>('Geometry');
  readonly currentDomain = this._currentDomain.asReadonly();

  currentObjectUuid: string | null = null;
  private graphSubject = new BehaviorSubject<NodeGraph>(this.createEmptyGraph());
  readonly GLOBAL_GEOMETRY_ID = 'GLOBAL_GEOMETRY_INSTANCE';

  graph$ = this.graphSubject.asObservable();

  private schema: WasmSchema | null = null;
  private schemaIndexByNumericId = new Map<number, WasmNodeDef>();
  private schemaDomainsByName = new Map<NodeGraphType, DomainSchema>();

  private nextNodeId = 1;
  private nextConnectionId = 1;

  private readonly wasmLoaderService = inject(WasmLoaderService);

  ensureSchemaLoaded(): void {
    if (this.schema) {
      return;
    }
    const raw = this.wasmLoaderService.getRegistrySchema();
    this.schema = JSON.parse(raw);
    this.buildIndex();
  }

  private buildIndex(): void {
    this.schemaIndexByNumericId.clear();
    this.schemaDomainsByName.clear();

    if (!this.schema?.domains) {
      return;
    }

    for (const domainSchema of this.schema.domains) {
      this.schemaDomainsByName.set(domainSchema.domain.name as NodeGraphType, domainSchema);

      for (const category of domainSchema.categories ?? []) {
        for (const node of category.nodes ?? []) {
          this.schemaIndexByNumericId.set(node.id, node);
        }
      }
    }
  }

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
    if (this.currentObjectUuid === objectUuid && this._currentDomain() === domain) {
      this.graphSubject.next(graph);
    }
  }

  switchDomain(domain: NodeGraphType): void {
    if (this.currentObjectUuid) {
      const graphsMap = this.getDomainGraphsMap(this._currentDomain());
      graphsMap.set(this.currentObjectUuid, this.graphSubject.value);
    }

    this._currentDomain.set(domain);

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

  enterGeometryGraph(): NodeGraph {
    this.switchDomain('Geometry');
    return this.currentGraph;
  }

  private createEmptyGraph(): NodeGraph {
    return {
      id: 'empty',
      name: 'No Object Selected',
      type: this._currentDomain(),
      nodes: new Map(),
      connections: new Map(),
      selectedNodes: new Set(),
      selectedConnections: new Set(),
    };
  }

  private getOrCreateGraph(domain: NodeGraphType, objectUuid: string, name?: string): NodeGraph {
    const map = this.getDomainGraphsMap(domain);

    let graph = map.get(objectUuid);
    if (!graph) {
      graph = {
        id: objectUuid,
        name: name ?? (domain === 'Geometry' ? 'Geometry Graph' : `Modeling Graph - ${objectUuid.slice(0, 8)}`),
        type: domain,
        nodes: new Map(),
        connections: new Map(),
        selectedNodes: new Set(),
        selectedConnections: new Set(),
      };
      map.set(objectUuid, graph);
    }

    return graph;
  }

  getOrCreateModelingGraph(objectUuid: string): NodeGraph {
    return this.getOrCreateGraph('Modeling', objectUuid);
  }

  getParentGraph(): NodeGraph | null {
    const stack = this.getDomainStack(this._currentDomain());
    if (stack.length === 0) {
      return null;
    }
    return stack[0].graph;
  }

  enterSubgraph(nodeId: number): boolean {
    const currentGraph = this.currentGraph;
    const node = currentGraph.nodes.get(nodeId);

    if (!node || node.category !== 'nodegraph') {
      return false;
    }

    const stack = this.getDomainStack(this._currentDomain());
    stack.push({
      objectUuid: this.currentObjectUuid,
      graph: currentGraph,
    });

    // Create empty subgraph
    const subgraph: NodeGraph = {
      id: `${nodeId}_subgraph`,
      name: `Subgraph - ${node.name}`,
      type: this._currentDomain(),
      nodes: new Map(),
      connections: new Map(),
      selectedNodes: new Set(),
      selectedConnections: new Set(),
    };

    this.graphSubject.next(subgraph);
    this.currentObjectUuid = `${nodeId}_subgraph`;
    return true;
  }

  populateSubgraph(nodes: GraphNode[], connections: NodeConnection[]): void {
    const graph = this.currentGraph;

    // Clear and populate nodes
    graph.nodes.clear();
    nodes.forEach((node) => {
      graph.nodes.set(node.nodeId, node);
    });

    // Clear and populate connections
    graph.connections.clear();
    connections.forEach((connection) => {
      graph.connections.set(connection.connectionId, connection);
    });

    this.graphSubject.next(graph);
  }

  exitSubgraph(): boolean {
    const stack = this.getDomainStack(this._currentDomain());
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
    const stack = this.getDomainStack(this._currentDomain());
    return stack.length > 0;
  }

  switchToObjectGraph(objectUuid: string): void {
    if (this._currentDomain() === 'Geometry') {
      console.warn('[GraphCoreService] switchToObjectGraph called for Geometry domain — ignored.');
      return;
    }

    const stack = this.getDomainStack(this._currentDomain());
    stack.length = 0;

    if (this.currentObjectUuid) {
      const graphsMap = this.getDomainGraphsMap(this._currentDomain());
      graphsMap.set(this.currentObjectUuid, this.graphSubject.value);
    }

    this.currentObjectUuid = objectUuid || 'default';

    const objectGraph = this.getOrCreateGraph(
      this._currentDomain(),
      this.currentObjectUuid,
      `nodegraph - ${this.currentObjectUuid.substring(0, 8)}`,
    );

    this.graphSubject.next(objectGraph);
  }

  clearObjectGraph(): void {
    if (this._currentDomain() === 'Geometry') {
      return;
    }

    this.currentObjectUuid = null;
    this.graphSubject.next(this.createEmptyGraph());
  }

  enterModelingGraph(objectUuid: string): NodeGraph {
    if (!objectUuid) {
      throw new Error('[GraphCoreService] enterModelingGraph requires objectUuid');
    }

    if (this._currentDomain() !== 'Modeling') {
      this.switchDomain('Modeling');
    }

    this.switchToObjectGraph(objectUuid);
    return this.currentGraph;
  }

  getDomainCategories(domain: NodeGraphType): CategorySchema[] {
    this.ensureSchemaLoaded();
    return this.schemaDomainsByName.get(domain)?.categories ?? [];
  }

  private resolveCategoryName(domain: NodeGraphType, categoryRef: number | undefined): string {
    if (categoryRef === undefined || categoryRef === null) {
      throw new Error('[GraphCoreService] categoryRef missing');
    }

    const domainSchema = this.schemaDomainsByName.get(domain);
    if (!domainSchema) {
      throw new Error(`[GraphCoreService] Domain "${domain}" not found in schema`);
    }

    const category = domainSchema.categories.find((c) => c.category.id === categoryRef);
    if (!category) {
      throw new Error(`[GraphCoreService] Category id ${categoryRef} not found in domain ${domain}`);
    }

    return category.category.name;
  }

  createGeometryNode(objectUuid: string, wasmNodeDefId: number, position: NodePosition): GraphNode {
    this.ensureSchemaLoaded();

    const def = this.schemaIndexByNumericId.get(wasmNodeDefId);
    if (!def) {
      throw new Error('[GraphCoreService] Schema node id not found: ' + wasmNodeDefId);
    }

    const domain = this._currentDomain();
    const nodeId = this.generateNodeId();
    const label = def.metadata?.label ?? `node_${wasmNodeDefId}`;

    const category = this.resolveCategoryName(domain, def.metadata?.category);

    const inputs: NodeInput[] = (def.signature?.inputs ?? []).map((i: any) => ({
      id: `${nodeId}_in_${i.name}`,
      name: i.name,
      type: i.data_type ?? 'Any',
      value: this.extractDefaultFromPort(i),
      connected: false,
      attributes: {},
      widget: i.widget ?? 'text',
      options: i.options ?? [],
    }));

    const outputs: NodeOutput[] = (def.signature?.outputs ?? []).map((o: any) => ({
      id: `${nodeId}_out_${o.name}`,
      name: o.name,
      type: o.data_type ?? 'Any',
      connections: [],
      attributes: {},
    }));

    const node: GraphNode = {
      uuid: this.generateNodeUuid(),
      nodeId,
      nodeDefId: String(wasmNodeDefId),
      name: label,
      category,
      position,
      inputs,
      outputs,
      collapsed: false,
    };

    this.addNode(node);
    return node;
  }

  ensureModelingRootNode(objectUuid: string, seedNode: GraphNode): GraphNode {
    const graph = this.getOrCreateModelingGraph(objectUuid);

    const existing = [...graph.nodes.values()].find((n) => n.attributes?.['rootForObject'] === objectUuid);
    if (existing) {
      return existing;
    }

    const rootNode: GraphNode = structuredClone(seedNode);
    rootNode.attributes = {
      ...(rootNode.attributes ?? {}),
      rootForObject: objectUuid,
      isRoot: true,
      sourceNodeUuid: seedNode.uuid,
    };

    graph.nodes.set(rootNode.nodeId, rootNode);
    this.graphSubject.next(graph);
    return rootNode;
  }

  addNode(node: GraphNode): void {
    const graph = this.currentGraph;

    if (this.currentObjectUuid) {
      const graphsMap = this.getDomainGraphsMap(this._currentDomain());
      if (!graphsMap.has(this.currentObjectUuid)) {
        graphsMap.set(this.currentObjectUuid, graph);
      }
    }

    graph.nodes.set(node.nodeId, node);
    this.graphSubject.next(graph);
  }

  removeNode(nodeId: number): void {
    const graph = this.currentGraph;
    graph.nodes.delete(nodeId);
    graph.selectedNodes.delete(nodeId);
    this.graphSubject.next(graph);
  }

  addConnection(connection: NodeConnection): void {
    const graph = this.currentGraph;
    graph.connections.set(connection.connectionId, connection);
    this.graphSubject.next(graph);
  }

  removeConnection(connectionId: number): void {
    const graph = this.currentGraph;
    graph.connections.delete(connectionId);
    this.graphSubject.next(graph);
  }

  updateNodePosition(nodeId: number, position: NodePosition): void {
    const graph = this.currentGraph;
    const node = graph.nodes.get(nodeId);
    if (node) {
      node.position = position;
      this.graphSubject.next(graph);
    }
  }

  updateNodeInputValue(nodeId: number, inputName: string, value: any): boolean {
    const graph = this.currentGraph;
    const node = graph.nodes.get(nodeId);
    if (!node) {
      return false;
    }

    const input = node.inputs.find((inp) => inp.name === inputName);
    if (!input) {
      return false;
    }

    if (input.value === value) {
      return false;
    }

    input.value = value;
    this.graphSubject.next(graph);
    return true;
  }

  selectNode(nodeId: number, addToSelection = false): void {
    const graph = this.currentGraph;
    if (!addToSelection) {
      graph.selectedNodes.clear();
      graph.selectedConnections.clear();
    }
    graph.selectedNodes.add(nodeId);
    this.graphSubject.next(graph);
  }

  private generateUuid(): string {
    return crypto.randomUUID().replace(/-/g, '_');
  }

  generateNodeId(): number {
    return this.nextNodeId++;
  }

  generateConnectionId(): number {
    return this.nextConnectionId++;
  }

  generateNodeUuid(): string {
    return this.generateUuid();
  }

  generateConnectionUuid(): string {
    return this.generateUuid();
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
