import { inject, Injectable, signal } from '@angular/core';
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
    PersistedGraph,
    PersistedGraphConnection,
    PersistedGraphNode,
    PersistedSceneDocument,
    WasmNodeDef,
    WasmSchema,
} from '@core/domains/node-graph/types/node-graph.types';
import { WasmLoaderService } from '@services/core/wasm-loader.service';

@Injectable({
    providedIn: 'root',
})
export class GraphCoreService {
    private readonly _currentDomain = signal<NodeGraphType>('Geometry');
    readonly currentDomain = this._currentDomain.asReadonly();

    private readonly _graph = signal<NodeGraph>(this.createEmptyGraph());
    readonly graph = this._graph.asReadonly();

    currentObjectUuid: string | null = null;
    readonly GLOBAL_GEOMETRY_ID = 'GLOBAL_GEOMETRY_INSTANCE';

    private domainGraphsMap = new Map<NodeGraphType, Map<string, NodeGraph>>();
    private domainStackMap = new Map<NodeGraphType, { objectUuid: string | null; graph: NodeGraph }[]>();

    private schema: WasmSchema | null = null;
    private schemaIndexByNumericId = new Map<number, WasmNodeDef>();
    private schemaDomainsByName = new Map<NodeGraphType, DomainSchema>();

    private readonly nodeIdByUuid = new Map<string, number>();
    private readonly nodeUuidById = new Map<number, string>();

    private schemaLoadPromise: Promise<void> | null = null;

    private nextNodeId = 1;
    private nextConnectionId = 1;

    private readonly _lastCreatedNodeId = signal<number | null>(null);
    readonly lastCreatedNodeId = this._lastCreatedNodeId.asReadonly();

    private readonly displayNodeCache = new Map<string, number | null>();

    private readonly wasmLoaderService = inject(WasmLoaderService);

    async ensureSchemaLoaded(): Promise<void> {
        if (this.schema) {
            return;
        }
        if (this.schemaLoadPromise) {
            return this.schemaLoadPromise;
        }

        this.schemaLoadPromise = (async () => {
            await this.wasmLoaderService.ready();
            const raw = this.wasmLoaderService.getRegistrySchema();
            this.schema = JSON.parse(raw);
            this.buildIndex();
        })().finally(() => {
            this.schemaLoadPromise = null;
        });

        return this.schemaLoadPromise;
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

    private indexNode(node: GraphNode): void {
        this.nodeIdByUuid.set(node.uuid, node.nodeId);
        this.nodeUuidById.set(node.nodeId, node.uuid);
    }

    private unindexNode(node: GraphNode): void {
        this.nodeIdByUuid.delete(node.uuid);
        this.nodeUuidById.delete(node.nodeId);
    }

    private reindexAllNodes(): void {
        this.nodeIdByUuid.clear();
        this.nodeUuidById.clear();
        for (const map of this.domainGraphsMap.values()) {
            for (const graph of map.values()) {
                for (const node of graph.nodes.values()) {
                    this.indexNode(node);
                }
            }
        }
    }

    getNodeUuidById(nodeId: number): string | null {
        return this.nodeUuidById.get(nodeId) ?? null;
    }

    getNodeIdByUuid(nodeUuid: string): number | null {
        return this.nodeIdByUuid.get(nodeUuid) ?? null;
    }

    get currentGraph(): NodeGraph {
        return this._graph();
    }

    private setGraph(next: NodeGraph): void {
        this._graph.set(next);

        if (this.currentObjectUuid) {
            this.getDomainGraphsMap(this._currentDomain()).set(this.currentObjectUuid, next);
        }
    }

    private cloneGraph(graph: NodeGraph): NodeGraph {
        return {
            ...graph,
            nodes: new Map(
                Array.from(graph.nodes.entries()).map(([id, node]) => [
                    id,
                    {
                        ...node,
                        position: { ...node.position },
                        inputs: node.inputs.map((inp) => ({
                            ...inp,
                            attributes: { ...(inp.attributes ?? {}) },
                        })),
                        outputs: node.outputs.map((out) => ({
                            ...out,
                            attributes: { ...(out.attributes ?? {}) },
                        })),
                    },
                ]),
            ),
            connections: new Map(
                Array.from(graph.connections.entries()).map(([id, conn]) => [
                    id,
                    {
                        ...conn,
                    },
                ]),
            ),
            selectedNodes: new Set(graph.selectedNodes),
            selectedConnections: new Set(graph.selectedConnections),
        };
    }

    private persistCurrentGraph(): void {
        if (!this.currentObjectUuid) {
            return;
        }
        this.getDomainGraphsMap(this._currentDomain()).set(this.currentObjectUuid, this.cloneGraph(this.currentGraph));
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
        const cloned = this.cloneGraph(graph);
        this.getDomainGraphsMap(domain).set(objectUuid, cloned);

        if (this.currentObjectUuid === objectUuid && this._currentDomain() === domain) {
            this._graph.set(cloned);
        }
    }

    switchDomain(domain: NodeGraphType): void {
        this.persistCurrentGraph();
        this._currentDomain.set(domain);

        if (domain === 'Geometry') {
            this.initializeGeometryGraph();
        } else {
            this.currentObjectUuid = null;
            this._graph.set(this.createEmptyGraph());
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

        this._graph.set(graphsMap.get(this.GLOBAL_GEOMETRY_ID)!);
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

        this.currentObjectUuid = `${nodeId}_subgraph`;
        this.setGraph(subgraph);
        return true;
    }

    populateSubgraph(nodes: GraphNode[], connections: NodeConnection[]): void {
        const next = this.cloneGraph(this.currentGraph);

        next.nodes.clear();
        for (const node of nodes) {
            next.nodes.set(node.nodeId, node);
            this.indexNode(node);
        }

        next.connections.clear();
        for (const connection of connections) {
            next.connections.set(connection.connectionId, connection);
        }

        this.setGraph(next);
    }

    exitSubgraph(): boolean {
        const stack = this.getDomainStack(this._currentDomain());
        if (stack.length === 0) {
            return false;
        }

        // Pop previous state from domain-specific stack
        const previousState = stack.pop()!;
        this.currentObjectUuid = previousState.objectUuid;
        this._graph.set(previousState.graph);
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

        this.persistCurrentGraph();

        this.currentObjectUuid = objectUuid || 'default';

        const objectGraph = this.getOrCreateGraph(
            this._currentDomain(),
            this.currentObjectUuid,
            `nodegraph - ${this.currentObjectUuid.substring(0, 8)}`,
        );

        this._graph.set(objectGraph);
    }

    clearObjectGraph(): void {
        if (this._currentDomain() === 'Geometry') {
            return;
        }

        this.currentObjectUuid = null;
        this._graph.set(this.createEmptyGraph());
    }

    enterModelingGraph(nodeId: string): NodeGraph {
        if (!nodeId) {
            throw new Error('[GraphCoreService] enterModelingGraph requires nodeId');
        }

        if (this._currentDomain() !== 'Modeling') {
            this.switchDomain('Modeling');
        }

        this.switchToObjectGraph(String(nodeId));
        return this.currentGraph;
    }

    private getGraphCacheKey(domain: NodeGraphType, objectUuid: string | null): string | null {
        if (!objectUuid) {
            return null;
        }
        return `${domain}:${objectUuid}`;
    }

    getCachedDisplayNodeForGraph(): number | null {
        const key = this.getGraphCacheKey(this._currentDomain(), this.currentObjectUuid);
        return key ? (this.displayNodeCache.get(key) ?? null) : null;
    }

    setCachedDisplayNodeForGraph(nodeId: number | null): void {
        const key = this.getGraphCacheKey(this._currentDomain(), this.currentObjectUuid);
        if (!key) {
            return;
        }
        this.displayNodeCache.set(key, nodeId);
    }

    exportGraphDocument(): PersistedSceneDocument {
        this.ensureSchemaLoaded();

        const graphs: PersistedGraph[] = [];
        const objects: PersistedSceneDocument['objects'] = [];

        for (const [domain, map] of this.domainGraphsMap.entries()) {
            for (const [objectUuid, graph] of map.entries()) {
                const persisted = this.exportSingleGraph(domain, objectUuid, graph);
                graphs.push(persisted);

                let obj = objects.find((o) => o.objectUuid === objectUuid);
                if (!obj) {
                    obj = { objectUuid, name: graph.name, graphs: {} };
                    objects.push(obj);
                }

                if (domain === 'Geometry') {
                    obj.graphs.geometry = persisted.graphUuid;
                } else if (domain === 'Modeling') {
                    obj.graphs.modeling = persisted.graphUuid;
                } else if (domain === 'Material') {
                    obj.graphs.material = persisted.graphUuid;
                }
            }
        }

        return {
            schema_version: 1,
            scene_uuid: this.currentObjectUuid ?? this.GLOBAL_GEOMETRY_ID,
            objects,
            graphs,
        };
    }

    private exportSingleGraph(domain: NodeGraphType, objectUuid: string, graph: NodeGraph): PersistedGraph {
        const nodes: PersistedGraphNode[] = [...graph.nodes.values()].map((n) => ({
            uuid: n.uuid,
            name: n.name,
            category: n.category,
            nodeDefId: n.nodeDefId,
            position: { ...n.position },
            collapsed: !!n.collapsed,
            attributes: structuredClone(n.attributes ?? {}),
            inputs: n.inputs.map((inp) => ({
                name: inp.name,
                type: inp.type,
                portKey: inp.attributes?.portKey ?? inp.name,
                value: inp.value,
                connected: inp.connected,
                attributes: structuredClone(inp.attributes ?? {}),
            })),
        }));

        const nodeByUuid = new Map<string, GraphNode>();
        for (const n of graph.nodes.values()) {
            nodeByUuid.set(n.uuid, n);
        }

        const connections: PersistedGraphConnection[] = [...graph.connections.values()].map((c) => {
            const fromNode = nodeByUuid.get(c.fromNodeUuid);
            const toNode = nodeByUuid.get(c.toNodeUuid);

            const fromOutput = fromNode?.outputs.find((o) => o.id === c.fromOutputId);
            const toInput = toNode?.inputs.find((i) => i.id === c.toInputId);

            return {
                uuid: c.uuid,
                fromNodeUuid: c.fromNodeUuid,
                fromPortKey: c.fromPortKey ?? fromOutput?.attributes?.portKey ?? fromOutput?.name ?? '',
                toNodeUuid: c.toNodeUuid,
                toPortKey: c.toPortKey ?? toInput?.attributes?.portKey ?? toInput?.name ?? '',
            };
        });

        return {
            graphUuid: graph.id,
            objectUuid,
            domain,
            nodes,
            connections,
        };
    }

    importGraphDocument(doc: PersistedSceneDocument): void {
        const nextDomainGraphs = new Map<NodeGraphType, Map<string, NodeGraph>>();

        for (const g of doc.graphs) {
            const graph = this.importSingleGraph(g);
            const map = nextDomainGraphs.get(g.domain as NodeGraphType) ?? new Map<string, NodeGraph>();
            map.set(g.objectUuid, graph);
            nextDomainGraphs.set(g.domain as NodeGraphType, map);
        }

        this.domainGraphsMap = nextDomainGraphs;
        this.reseedRuntimeCounters();
        this.reindexAllNodes();

        const current =
            this.domainGraphsMap.get(this._currentDomain())?.get(this.currentObjectUuid ?? '') ??
            this.createEmptyGraph();

        this._graph.set(current);
    }

    private importSingleGraph(doc: PersistedGraph): NodeGraph {
        const nodes = new Map<number, GraphNode>();
        const nodeByUuid = new Map<string, GraphNode>();

        for (const p of doc.nodes) {
            const nodeId = this.generateNodeId();

            const node: GraphNode = {
                uuid: p.uuid,
                nodeId,
                nodeDefId: String(p.nodeDefId),
                name: p.name,
                category: p.category,
                position: { ...p.position },
                inputs: this.buildInputsFromSchema(p.nodeDefId, nodeId, p.inputs),
                outputs: this.buildOutputsFromSchema(p.nodeDefId, nodeId),
                collapsed: p.collapsed,
                attributes: structuredClone(p.attributes ?? {}),
            };

            nodes.set(nodeId, node);
            nodeByUuid.set(node.uuid, node);
        }

        const inputByNodeUuidAndKey = new Map<string, Map<string, NodeInput>>();
        const outputByNodeUuidAndKey = new Map<string, Map<string, NodeOutput>>();

        for (const node of nodeByUuid.values()) {
            const inputMap = new Map<string, NodeInput>();
            for (const inp of node.inputs) {
                inputMap.set(inp.attributes?.portKey ?? inp.name, inp);
            }
            inputByNodeUuidAndKey.set(node.uuid, inputMap);

            const outputMap = new Map<string, NodeOutput>();
            for (const out of node.outputs) {
                outputMap.set(out.attributes?.portKey ?? out.name, out);
            }
            outputByNodeUuidAndKey.set(node.uuid, outputMap);
        }

        const connections = new Map<number, NodeConnection>();

        for (const c of doc.connections) {
            const fromNode = nodeByUuid.get(c.fromNodeUuid);
            const toNode = nodeByUuid.get(c.toNodeUuid);
            if (!fromNode || !toNode) {
                continue;
            }

            const fromOutput = outputByNodeUuidAndKey.get(c.fromNodeUuid)?.get(c.fromPortKey);
            const toInput = inputByNodeUuidAndKey.get(c.toNodeUuid)?.get(c.toPortKey);
            if (!fromOutput || !toInput) {
                continue;
            }

            const conn: NodeConnection = {
                uuid: c.uuid,
                connectionId: this.generateConnectionId(),
                fromNodeUuid: fromNode.uuid,
                fromNodeId: fromNode.nodeId,
                toNodeUuid: toNode.uuid,
                toNodeId: toNode.nodeId,
                fromOutputId: fromOutput.id,
                toInputId: toInput.id,
                type: 'default',
                fromPortKey: c.fromPortKey,
                toPortKey: c.toPortKey,
            };

            connections.set(conn.connectionId, conn);
        }

        return {
            id: doc.graphUuid,
            name: 'Graph',
            type: doc.domain as NodeGraphType,
            nodes,
            connections,
            selectedNodes: new Set(),
            selectedConnections: new Set(),
        };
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

    findNodeDefByName(domain: NodeGraphType, label: string): WasmNodeDef | undefined {
        this.ensureSchemaLoaded();
        const domainSchema = this.schemaDomainsByName.get(domain);
        if (!domainSchema) {
            return undefined;
        }

        for (const category of domainSchema.categories ?? []) {
            const found = category.nodes?.find((n) => n.metadata?.label === label);
            if (found) {
                return found;
            }
        }
        return undefined;
    }

    getNodeDef(node: GraphNode): WasmNodeDef | undefined {
        this.ensureSchemaLoaded();
        return this.schemaIndexByNumericId.get(Number(node.nodeDefId));
    }

    /** True if ANY output port of the node has data_type === outputType. O(outputs). */
    nodeHasOutputType(node: GraphNode, outputType: string): boolean {
        return node.outputs.some((o) => o.type === outputType);
    }

    /** First output port matching outputType, or null. */
    getFirstOutputOfType(node: GraphNode, outputType: string): NodeOutput | null {
        return node.outputs.find((o) => o.type === outputType) ?? null;
    }

    /** First input port matching inputType, or null. */
    getFirstInputOfType(node: GraphNode, inputType: string): NodeInput | null {
        return node.inputs.find((i) => i.type === inputType) ?? null;
    }

    private getPortKeyFromInput(input: NodeInput): string {
        return input.attributes?.portKey ?? input.name;
    }

    private getPortKeyFromOutput(output: NodeOutput): string {
        return output.attributes?.portKey ?? output.name;
    }

    private reseedRuntimeCounters(): void {
        let maxNodeId = 0;
        let maxConnectionId = 0;

        for (const map of this.domainGraphsMap.values()) {
            for (const graph of map.values()) {
                for (const node of graph.nodes.values()) {
                    if (node.nodeId > maxNodeId) {
                        maxNodeId = node.nodeId;
                    }
                }
                for (const conn of graph.connections.values()) {
                    if (conn.connectionId > maxConnectionId) {
                        maxConnectionId = conn.connectionId;
                    }
                }
            }
        }

        this.nextNodeId = maxNodeId + 1;
        this.nextConnectionId = maxConnectionId + 1;
    }

    private buildOutputsFromSchema(nodeDefId: string, nodeId: number): NodeOutput[] {
        this.ensureSchemaLoaded();
        const def = this.schemaIndexByNumericId.get(Number(nodeDefId));
        if (!def) {
            return [];
        }

        return (def.signature?.outputs ?? []).map((o, idx) => ({
            id: `${nodeId}_out_${idx}`,
            name: o.name,
            type: o.data_type ?? 'Any',
            connections: [],
            attributes: {
                portKey: o.name,
            },
        }));
    }

    private buildInputsFromSchema(
        nodeDefId: string,
        nodeId: number,
        persistedInputs: PersistedGraphNode['inputs'],
    ): NodeInput[] {
        this.ensureSchemaLoaded();
        const def = this.schemaIndexByNumericId.get(Number(nodeDefId));
        if (!def) {
            return [];
        }

        const persistedByKey = new Map(persistedInputs.map((p) => [p.attributes.portKey, p]));

        return (def.signature?.inputs ?? []).map((i, idx) => {
            const persisted = persistedByKey.get(i.name);
            return {
                id: `${nodeId}_in_${idx}`,
                name: i.name,
                type: i.data_type ?? 'Any',
                value: persisted?.value ?? this.extractDefaultFromPort(i),
                connected: persisted?.connected ?? false,
                attributes: {
                    ...(persisted?.attributes ?? {}),
                    portKey: i.name,
                },
                widget: i.widget ?? 'text',
                options: i.options ?? [],
            };
        });
    }

    private normalizeConnection(connection: NodeConnection): NodeConnection {
        const fromNode = this.currentGraph.nodes.get(connection.fromNodeId);
        const toNode = this.currentGraph.nodes.get(connection.toNodeId);

        const fromOutput = fromNode?.outputs.find((o) => o.id === connection.fromOutputId);
        const toInput = toNode?.inputs.find((i) => i.id === connection.toInputId);

        return {
            ...connection,
            fromPortKey:
                connection.fromPortKey ??
                this.getPortKeyFromOutput(fromOutput ?? fromNode?.outputs[0] ?? ({} as NodeOutput)),
            toPortKey:
                connection.toPortKey ?? this.getPortKeyFromInput(toInput ?? toNode?.inputs[0] ?? ({} as NodeInput)),
        };
    }

    createGeometryNode(wasmNodeDefId: number, position: NodePosition, attributes: Record<string, any> = {}): GraphNode {
        this.ensureSchemaLoaded();

        const def = this.schemaIndexByNumericId.get(wasmNodeDefId);
        if (!def) {
            throw new Error('[GraphCoreService] Schema node id not found: ' + wasmNodeDefId);
        }

        const domain = this._currentDomain();
        const nodeId = this.generateNodeId();
        const label = def.metadata?.label ?? `node_${wasmNodeDefId}`;
        const category = this.resolveCategoryName(domain, def.metadata?.category);

        const inputs: NodeInput[] = (def.signature?.inputs ?? []).map((i: any, idx: number) => ({
            id: `${nodeId}_in_${idx}`,
            name: i.name,
            type: i.data_type ?? 'Any',
            value: this.extractDefaultFromPort(i),
            connected: false,
            attributes: {
                ...(i.attributes ?? {}),
                portKey: i.name,
            },
            widget: i.widget ?? 'text',
            options: i.options ?? [],
        }));

        const outputs: NodeOutput[] = (def.signature?.outputs ?? []).map((o: any, idx: number) => ({
            id: `${nodeId}_out_${idx}`,
            name: o.name,
            type: o.data_type ?? 'Any',
            connections: [],
            attributes: {
                portKey: o.name,
            },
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
            attributes,
        };

        this.addNode(node);
        this._lastCreatedNodeId.set(node.nodeId);
        return node;
    }

    addNode(node: GraphNode): void {
        const next = this.cloneGraph(this.currentGraph);
        next.nodes.set(node.nodeId, node);
        this.setGraph(next);
        this.indexNode(node);
    }

    updateNode(nodeId: number, nextNode: GraphNode): boolean {
        const current = this.currentGraph;
        if (!current.nodes.has(nodeId)) {
            return false;
        }

        const nextGraph: NodeGraph = {
            ...current,
            nodes: new Map(current.nodes),
        };

        nextGraph.nodes.set(nodeId, nextNode);
        this._graph.set(nextGraph);
        return true;
    }

    removeNode(nodeId: number): void {
        const node = this.currentGraph.nodes.get(nodeId);

        const next = this.cloneGraph(this.currentGraph);
        next.nodes.delete(nodeId);
        next.selectedNodes.delete(nodeId);
        this.setGraph(next);

        if (node) {
            this.unindexNode(node);
        }
    }

    selectNode(nodeId: number, addToSelection = false): void {
        const next = this.cloneGraph(this.currentGraph);

        if (!addToSelection) {
            next.selectedNodes.clear();
            next.selectedConnections.clear();
        }

        next.selectedNodes.add(nodeId);
        this.setGraph(next);
    }

    updateNodePosition(nodeId: number, position: NodePosition): void {
        const current = this.currentGraph;
        const node = current.nodes.get(nodeId);
        if (!node) {
            return;
        }

        const next = this.cloneGraph(current);
        const nextNode = next.nodes.get(nodeId);
        if (nextNode) {
            nextNode.position = position;
            this.setGraph(next);
        }
    }

    updateNodeInputValue(nodeId: number, inputName: string, value: any): boolean {
        const current = this.currentGraph;
        const node = current.nodes.get(nodeId);
        if (!node) {
            return false;
        }

        let changed = false;

        const nextInputs = node.inputs.map((inp) => {
            if (inp.name !== inputName) {
                return inp;
            }
            if (inp.value === value) {
                return inp;
            }
            changed = true;
            return { ...inp, value };
        });

        if (!changed) {
            return false;
        }

        const nextNode = { ...node, inputs: nextInputs };
        const nextNodes = new Map(current.nodes);
        nextNodes.set(nodeId, nextNode);

        const nextGraph = { ...current, nodes: nextNodes };
        this.setGraph(nextGraph);
        return true;
    }

    addConnection(connection: NodeConnection): void {
        const next = this.cloneGraph(this.currentGraph);
        next.connections.set(connection.connectionId, this.normalizeConnection(connection));
        this.setGraph(next);
    }

    removeConnection(connectionId: number): void {
        const next = this.cloneGraph(this.currentGraph);
        next.connections.delete(connectionId);
        this.setGraph(next);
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
