import { inject, Injectable, signal } from '@angular/core';
import {
    CategorySchema,
    DomainSchema,
    Node,
    NodeConnection,
    NodeGraph,
    NodeGraphDomain,
    NodeGraphInterface,
    NodeInput,
    NodeKind,
    NodeOutput,
    NodePosition,
    PersistedGraph,
    PersistedGraphConnection,
    PersistedGraphNode,
    PersistedSceneDocument,
    WasmNodeDef,
    WasmSchema,
} from '@core/domains/node-graph/types/node-graph.types';
import { WasmSchemaApiService } from '@services/core/wasm/api/wasm-schema-api.service';
import { WasmLoaderService } from '@services/core/wasm/wasm-loader.service';

@Injectable({
    providedIn: 'root',
})
export class GraphCoreService {
    private readonly wasmLoaderService = inject(WasmLoaderService);
    private readonly wasmSchemaApiService = inject(WasmSchemaApiService);

    readonly GLOBAL_GEOMETRY_ID = 'GLOBAL_GEOMETRY_INSTANCE';

    private domainGraphsMap = new Map<NodeGraphDomain, Map<string, NodeGraph>>();

    private schema: WasmSchema | null = null;
    private schemaIndexByNumericId = new Map<number, WasmNodeDef>();
    private schemaDomainsByName = new Map<NodeGraphDomain, DomainSchema>();

    private readonly nodeIdByUuid = new Map<string, number>();
    private readonly nodeUuidById = new Map<number, string>();

    private schemaLoadPromise: Promise<void> | null = null;

    private nextNodeId = 1;
    private nextConnectionId = 1;

    private readonly _documentVersion = signal(0);
    readonly documentVersion = this._documentVersion.asReadonly();

    async ensureSchemaLoaded(): Promise<void> {
        if (this.schema) {
            return;
        }
        if (this.schemaLoadPromise) {
            return this.schemaLoadPromise;
        }

        this.schemaLoadPromise = (async () => {
            await this.wasmLoaderService.ready();
            const raw = await this.wasmSchemaApiService.getRegistrySchema();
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
            this.schemaDomainsByName.set(domainSchema.domain.name as NodeGraphDomain, domainSchema);

            for (const category of domainSchema.categories ?? []) {
                for (const node of category.nodes ?? []) {
                    this.schemaIndexByNumericId.set(node.id, node);
                }
            }
        }
    }

    private indexNode(node: Node): void {
        this.nodeIdByUuid.set(node.uuid, node.nodeId);
        this.nodeUuidById.set(node.nodeId, node.uuid);
    }

    private unindexNode(node: Node): void {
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

    /** Every node, across all domains and graphs, that carries the given data reference. */
    getNodesWithDataRef(key: string): Node[] {
        const result: Node[] = [];

        for (const map of this.domainGraphsMap.values()) {
            for (const graph of map.values()) {
                for (const node of graph.nodes.values()) {
                    if (node.dataRefs?.[key]) {
                        result.push(node);
                    }
                }
            }
        }

        return result;
    }

    /** Finds a node by its session-unique id in any graph of the domain. */
    findNodeById(domain: NodeGraphDomain, nodeId: number): Node | undefined {
        for (const graph of this.getDomainGraphsMap(domain).values()) {
            const node = graph.nodes.get(nodeId);

            if (node) {
                return node;
            }
        }

        return undefined;
    }

    cloneGraph(graph: NodeGraph): NodeGraph {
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
                        dataRefs: node.dataRefs
                            ? Object.fromEntries(
                                  Object.entries(node.dataRefs).map(([key, ref]) => [
                                      key,
                                      {
                                          ...ref,
                                          metadata: ref.metadata ? { ...ref.metadata } : undefined,
                                      },
                                  ]),
                              )
                            : undefined,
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
            displayNodeId: graph.displayNodeId,
            interface: structuredClone(
                graph.interface ?? {
                    inputs: [],
                    outputs: [],
                },
            ),
        };
    }

    private getDomainGraphsMap(domain: NodeGraphDomain): Map<string, NodeGraph> {
        if (!this.domainGraphsMap.has(domain)) {
            this.domainGraphsMap.set(domain, new Map());
        }
        return this.domainGraphsMap.get(domain)!;
    }

    getGraphForObject(domain: NodeGraphDomain, objectUuid: string): NodeGraph | undefined {
        return this.getDomainGraphsMap(domain).get(objectUuid);
    }

    getDisplayNodeForGraph(domain: NodeGraphDomain, objectUuid: string): number | null {
        return this.getDomainGraphsMap(domain).get(objectUuid)?.displayNodeId ?? null;
    }

    setDisplayNodeForGraph(domain: NodeGraphDomain, objectUuid: string, nodeId: number | null): boolean {
        const graph = this.getDomainGraphsMap(domain).get(objectUuid);

        if (!graph) {
            return false;
        }

        if (nodeId !== null && !graph.nodes.has(nodeId)) {
            console.warn(`[GraphCoreService] Refusing invalid display node ${nodeId} for ${domain}/${objectUuid}`);
            return false;
        }

        if (graph.displayNodeId === nodeId) {
            return true;
        }

        graph.displayNodeId = nodeId;
        this.touchDocument();

        return true;
    }

    createEmptyGraph(domain: NodeGraphDomain): NodeGraph {
        return {
            id: 'empty',
            name: 'No Object Selected',
            type: domain,
            nodes: new Map(),
            connections: new Map(),
            selectedNodes: new Set(),
            selectedConnections: new Set(),
            displayNodeId: null,
            parentGraphId: null,
            ownerNodeUuid: null,
            interface: {
                inputs: [],
                outputs: [],
            },
        };
    }

    private getOrCreateGraph(
        domain: NodeGraphDomain,
        objectUuid: string,
        name?: string,
        parentGraphId: string | null = null,
        ownerNodeUuid: string | null = null,
    ): NodeGraph {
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
                displayNodeId: null,
                parentGraphId,
                ownerNodeUuid,
                interface: {
                    inputs: [],
                    outputs: [],
                },
            };
            map.set(objectUuid, graph);
        }

        return graph;
    }

    ensureGraph(
        domain: NodeGraphDomain,
        objectUuid: string,
        name?: string,
        parentGraphId: string | null = null,
        ownerNodeUuid: string | null = null,
    ): NodeGraph {
        return this.getOrCreateGraph(domain, objectUuid, name, parentGraphId, ownerNodeUuid);
    }

    commitGraph(domain: NodeGraphDomain, objectUuid: string | null, graph: NodeGraph): void {
        if (!objectUuid) {
            return;
        }

        this.getDomainGraphsMap(domain).set(objectUuid, this.cloneGraph(graph));

        for (const node of graph.nodes.values()) {
            this.indexNode(node);
        }

        this._documentVersion.update((version) => version + 1);
    }

    /**
     * Clears the contents of a graph but preserves the graph itself,
     * including its ID, parentGraphId, and ownerNodeUuid.
     */
    clearGraphContents(domain: NodeGraphDomain, objectUuid: string): boolean {
        const map = this.getDomainGraphsMap(domain);
        const graph = map.get(objectUuid);

        if (!graph) {
            return false;
        }

        const childGraphIds = [...map.entries()]
            .filter(([, child]) => child.parentGraphId === objectUuid)
            .map(([childId]) => childId);

        for (const childGraphId of childGraphIds) {
            this.removeGraphTree(domain, childGraphId);
        }

        for (const node of graph.nodes.values()) {
            this.unindexNode(node);
        }

        map.set(objectUuid, {
            ...graph,
            nodes: new Map(),
            connections: new Map(),
            selectedNodes: new Set(),
            selectedConnections: new Set(),
            displayNodeId: null,
        });

        this.touchDocument();
        return true;
    }

    /** Removes a graph and all descendant subgraphs. */
    private removeGraphTree(domain: NodeGraphDomain, graphId: string): void {
        const map = this.getDomainGraphsMap(domain);
        const graph = map.get(graphId);

        if (!graph) {
            return;
        }

        const childGraphIds = [...map.entries()]
            .filter(([, child]) => child.parentGraphId === graphId)
            .map(([childId]) => childId);

        for (const childGraphId of childGraphIds) {
            this.removeGraphTree(domain, childGraphId);
        }

        for (const node of graph.nodes.values()) {
            this.unindexNode(node);
        }

        map.delete(graphId);
    }

    createSubgraphForNode(
        domain: NodeGraphDomain,
        parentGraphId: string,
        nodeUuid: string,
        subgraphId: string,
        name: string,
    ): NodeGraph {
        const parentGraph = this.getDomainGraphsMap(domain).get(parentGraphId);

        if (!parentGraph) {
            throw new Error(`[GraphCoreService] Parent graph not found: ${domain}/${parentGraphId}`);
        }

        const node = [...parentGraph.nodes.values()].find((candidate) => candidate.uuid === nodeUuid);

        if (!node) {
            throw new Error(`[GraphCoreService] Node ${nodeUuid} not found in graph ${parentGraphId}`);
        }

        if (node.subgraphId && node.subgraphId !== subgraphId) {
            throw new Error(`[GraphCoreService] Node ${nodeUuid} already owns subgraph ${node.subgraphId}`);
        }

        const map = this.getDomainGraphsMap(domain);
        const existing = map.get(subgraphId);

        if (existing) {
            // Repair the owner link if the graph exists but the node link is missing.
            const latestParent = map.get(parentGraphId);
            const latestNode = latestParent
                ? [...latestParent.nodes.values()].find((candidate) => candidate.uuid === nodeUuid)
                : undefined;

            if (latestParent && latestNode && latestNode.subgraphId !== subgraphId) {
                const nextParent = this.cloneGraph(latestParent);
                const nextNode = nextParent.nodes.get(latestNode.nodeId);

                if (nextNode) {
                    nextNode.subgraphId = subgraphId;
                    map.set(parentGraphId, nextParent);
                    this.touchDocument();
                }
            }

            return existing;
        }

        const nextParent = this.cloneGraph(parentGraph);
        const nextNode = nextParent.nodes.get(node.nodeId);

        if (!nextNode) {
            throw new Error(`[GraphCoreService] Node ${node.nodeId} disappeared while creating subgraph`);
        }

        nextNode.subgraphId = subgraphId;

        this.getDomainGraphsMap(domain).set(parentGraphId, nextParent);

        const subgraph: NodeGraph = {
            id: subgraphId,
            name,
            type: domain,
            nodes: new Map(),
            connections: new Map(),
            selectedNodes: new Set(),
            selectedConnections: new Set(),
            displayNodeId: null,
            parentGraphId,
            ownerNodeUuid: node.uuid,
            interface: {
                inputs: [],
                outputs: [],
            },
        };

        this.getDomainGraphsMap(domain).set(subgraphId, subgraph);

        this.touchDocument();

        return subgraph;
    }

    /**
     * Moves the given nodes into a new subgraph and replaces them with a
     * 'nodegraph' owner node. Boundary connections are rerouted through the
     * subgraph interface. Returns the owner node, or null if nothing to group.
     */
    groupNodesIntoSubgraph(domain: NodeGraphDomain, graphKey: string, nodeIds: readonly number[]): Node | null {
        const map = this.getDomainGraphsMap(domain);
        const parent = map.get(graphKey);

        if (!parent) {
            return null;
        }

        const selected = new Set(nodeIds.filter((id) => parent.nodes.has(id)));

        if (selected.size === 0) {
            return null;
        }

        const next = this.cloneGraph(parent);
        const ownerId = this.generateNodeId();
        const ownerUuid = this.generateNodeUuid();
        const subgraphId = `${ownerUuid}_subgraph`;
        const ownerName = this.generateSubgraphName(domain);

        const moved = new Map<number, Node>();
        let sumX = 0;
        let sumY = 0;

        for (const id of selected) {
            const node = next.nodes.get(id)!;
            moved.set(id, node);
            next.nodes.delete(id);
            sumX += node.position.x;
            sumY += node.position.y;
        }

        const innerConnections = new Map<number, NodeConnection>();
        const ownerInputs: NodeInput[] = [];
        const ownerOutputs: NodeOutput[] = [];
        const iface: NodeGraphInterface = { inputs: [], outputs: [] };
        const ownerOutputBySource = new Map<string, NodeOutput>();
        const usedKeys = new Set<string>();

        const uniqueKey = (base: string): string => {
            let key = base;
            let n = 2;
            while (usedKeys.has(key)) {
                key = `${base} ${n++}`;
            }
            usedKeys.add(key);
            return key;
        };

        const exposeOutput = (source: Node, sourceOutput: NodeOutput): NodeOutput => {
            const sourceKey = `${source.nodeId}:${sourceOutput.id}`;
            let ownerOutput = ownerOutputBySource.get(sourceKey);

            if (!ownerOutput) {
                const key = uniqueKey(`${sourceOutput.name}`);
                ownerOutput = {
                    id: `${ownerId}_out_${ownerOutputs.length}`,
                    name: key,
                    type: sourceOutput.type,
                    connections: [],
                    attributes: { portKey: key },
                };
                ownerOutputs.push(ownerOutput);
                ownerOutputBySource.set(sourceKey, ownerOutput);
                iface.outputs.push({
                    key,
                    source: { nodeUuid: source.uuid, portKey: this.getPortKeyFromOutput(sourceOutput) },
                });
            }

            return ownerOutput;
        };

        for (const conn of [...next.connections.values()]) {
            const fromSelected = selected.has(conn.fromNodeId);
            const toSelected = selected.has(conn.toNodeId);

            if (fromSelected && toSelected) {
                next.connections.delete(conn.connectionId);
                innerConnections.set(conn.connectionId, conn);
                continue;
            }

            if (toSelected) {
                const target = moved.get(conn.toNodeId)!;
                const targetInput = target.inputs.find((i) => i.id === conn.toInputId);

                if (!targetInput) {
                    next.connections.delete(conn.connectionId);
                    continue;
                }

                const key = uniqueKey(`${targetInput.name}`);
                const ownerInput: NodeInput = {
                    id: `${ownerId}_in_${ownerInputs.length}`,
                    name: key,
                    type: targetInput.type,
                    value: targetInput.value,
                    connected: true,
                    connectionId: conn.connectionId,
                    attributes: { portKey: key },
                };

                ownerInputs.push(ownerInput);
                iface.inputs.push({
                    key,
                    target: { nodeUuid: target.uuid, portKey: this.getPortKeyFromInput(targetInput) },
                });

                targetInput.connected = false;
                targetInput.connectionId = undefined;

                next.connections.set(conn.connectionId, {
                    ...conn,
                    toNodeId: ownerId,
                    toNodeUuid: ownerUuid,
                    toInputId: ownerInput.id,
                    toPortKey: key,
                });
            } else if (fromSelected) {
                const source = moved.get(conn.fromNodeId)!;
                const sourceOutput = source.outputs.find((o) => o.id === conn.fromOutputId);

                if (!sourceOutput) {
                    next.connections.delete(conn.connectionId);
                    continue;
                }

                const ownerOutput = exposeOutput(source, sourceOutput);

                ownerOutput.connections.push(String(conn.connectionId));

                next.connections.set(conn.connectionId, {
                    ...conn,
                    fromNodeId: ownerId,
                    fromNodeUuid: ownerUuid,
                    fromOutputId: ownerOutput.id,
                    fromPortKey: ownerOutput.name,
                });
            }
        }

        const consumedInside = new Set<string>();

        for (const conn of innerConnections.values()) {
            consumedInside.add(`${conn.fromNodeId}:${conn.fromOutputId}`);
        }

        for (const node of moved.values()) {
            for (const output of node.outputs) {
                if (!consumedInside.has(`${node.nodeId}:${output.id}`)) {
                    exposeOutput(node, output);
                }
            }
        }

        // If the display node moves inside, the owner takes over as display target.
        const displayInside = next.displayNodeId !== null && selected.has(next.displayNodeId);

        if (displayInside) {
            const displayNode = moved.get(next.displayNodeId!)!;

            for (const output of displayNode.outputs) {
                exposeOutput(displayNode, output);
            }
        }

        // Nested owners moved into the new subgraph now have it as their parent.
        for (const node of moved.values()) {
            const child = node.subgraphId ? map.get(node.subgraphId) : undefined;

            if (child) {
                map.set(child.id, { ...child, parentGraphId: subgraphId });
            }
        }

        const owner: Node = {
            uuid: ownerUuid,
            nodeId: ownerId,
            nodeDefId: '0',
            name: ownerName,
            category: 'nodegraph',
            kind: 'object',
            position: { x: sumX / moved.size, y: sumY / moved.size },
            inputs: ownerInputs,
            outputs: ownerOutputs,
            subgraphId,
            collapsed: false,
            attributes: {},
        };

        next.nodes.set(ownerId, owner);
        next.selectedNodes = new Set([ownerId]);
        next.selectedConnections.clear();

        // The moved display node no longer exists in this graph.
        if (displayInside) {
            next.displayNodeId = ownerId;
        }

        map.set(graphKey, next);
        map.set(subgraphId, {
            id: subgraphId,
            name: `Subgraph - ${owner.name}`,
            type: domain,
            nodes: moved,
            connections: innerConnections,
            selectedNodes: new Set(),
            selectedConnections: new Set(),
            displayNodeId: null,
            parentGraphId: graphKey,
            ownerNodeUuid: ownerUuid,
            interface: iface,
        });

        this.indexNode(owner);
        this.touchDocument();

        return owner;
    }

    setNodeSubgraph(domain: NodeGraphDomain, graphId: string, nodeId: number, subgraphId: string | null): boolean {
        const graph = this.getDomainGraphsMap(domain).get(graphId);

        if (!graph) {
            return false;
        }

        const node = graph.nodes.get(nodeId);

        if (!node) {
            return false;
        }

        const nextGraph = this.cloneGraph(graph);
        const nextNode = nextGraph.nodes.get(nodeId);

        if (!nextNode) {
            return false;
        }

        nextNode.subgraphId = subgraphId;

        this.getDomainGraphsMap(domain).set(graphId, nextGraph);

        this.touchDocument();

        return true;
    }

    getSubgraphForNode(domain: NodeGraphDomain, node: Node): NodeGraph | undefined {
        if (!node.subgraphId) {
            return undefined;
        }

        return this.getDomainGraphsMap(domain).get(node.subgraphId);
    }

    private generateSubgraphName(domain: NodeGraphDomain, base = 'Subgraph'): string {
        const used = new Set<string>();

        for (const graph of this.getDomainGraphsMap(domain).values()) {
            for (const node of graph.nodes.values()) {
                if (node.category === 'nodegraph') {
                    used.add(node.name);
                }
            }
        }

        if (!used.has(base)) {
            return base;
        }

        const index = 1;
        let candidate: string;

        do {
            candidate = `${base}.${String(index).padStart(3, '0')}`;
        } while (used.has(candidate));

        return candidate;
    }

    private touchDocument(): void {
        this._documentVersion.update((value) => value + 1);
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
            scene_uuid: this.GLOBAL_GEOMETRY_ID,
            objects,
            graphs,
        };
    }

    private exportSingleGraph(domain: NodeGraphDomain, objectUuid: string, graph: NodeGraph): PersistedGraph {
        const nodes: PersistedGraphNode[] = [...graph.nodes.values()].map((n) => {
            return {
                uuid: n.uuid,
                name: n.name,
                category: n.category,
                nodeDefId: n.nodeDefId,
                kind: n.kind,
                position: { ...n.position },
                collapsed: !!n.collapsed,
                subgraphId: n.subgraphId ?? null,
                attributes: structuredClone(n.attributes ?? {}),
                dataRefs: n.dataRefs ? { ...n.dataRefs } : undefined,
                inputs: n.inputs.map((inp) => ({
                    name: inp.name,
                    type: inp.type,
                    portKey: inp.attributes?.portKey ?? inp.name,
                    value: inp.value,
                    connected: inp.connected,
                    attributes: structuredClone(inp.attributes ?? {}),
                })),
            };
        });

        const nodeByUuid = new Map<string, Node>();

        for (const node of graph.nodes.values()) {
            nodeByUuid.set(node.uuid, node);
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

        const displayNodeUuid =
            graph.displayNodeId !== null ? (graph.nodes.get(graph.displayNodeId)?.uuid ?? null) : null;

        return {
            graphUuid: graph.id,
            objectUuid,
            domain,
            parentGraphId: graph.parentGraphId ?? null,
            ownerNodeUuid: graph.ownerNodeUuid ?? null,
            displayNodeUuid,
            nodes,
            connections,
            interface: structuredClone(
                graph.interface ?? {
                    inputs: [],
                    outputs: [],
                },
            ),
        };
    }

    importGraphDocument(doc: PersistedSceneDocument): void {
        type Built = {
            doc: PersistedGraph;
            nodes: Map<number, Node>;
            nodeByUuid: Map<string, Node>;
        };

        const built = new Map<string, Built>();
        const persistedByUuid = new Map<string, PersistedGraphNode>();

        // Phase 1: nodes. Owners start with no ports.
        for (const pg of doc.graphs) {
            const nodes = new Map<number, Node>();
            const nodeByUuid = new Map<string, Node>();

            for (const p of pg.nodes) {
                const nodeId = this.generateNodeId();
                const isOwner = p.category === 'nodegraph';

                const node: Node = {
                    uuid: p.uuid,
                    nodeId,
                    nodeDefId: String(p.nodeDefId),
                    name: p.name,
                    category: p.category,
                    kind: p.kind,
                    position: { ...p.position },
                    inputs: isOwner ? [] : this.buildInputsFromSchema(p.nodeDefId, nodeId, p.inputs),
                    outputs: isOwner ? [] : this.buildOutputsFromSchema(p.nodeDefId, nodeId),
                    subgraphId: p.subgraphId ?? null,
                    collapsed: p.collapsed,
                    attributes: structuredClone(p.attributes ?? {}),
                    dataRefs: structuredClone(p.dataRefs ?? {}),
                };

                nodes.set(nodeId, node);
                nodeByUuid.set(node.uuid, node);
                persistedByUuid.set(p.uuid, p);
            }

            built.set(pg.objectUuid, { doc: pg, nodes, nodeByUuid });
        }

        // Phase 2: owner ports, derived from the child graph's interface.
        const resolved = new Set<string>();

        const resolveOwnerPorts = (owner: Node): void => {
            if (resolved.has(owner.uuid)) {
                return;
            }
            resolved.add(owner.uuid);

            const child = owner.subgraphId ? built.get(owner.subgraphId) : undefined;

            if (!child) {
                console.warn('[GraphCoreService] Owner has no subgraph in document', owner.uuid);
                return;
            }

            const iface = child.doc.interface ?? { inputs: [], outputs: [] };
            const savedInputs = new Map(
                (persistedByUuid.get(owner.uuid)?.inputs ?? []).map((i) => [i.portKey, i] as const),
            );

            owner.inputs = iface.inputs.map((item, index): NodeInput => {
                const target = child.nodeByUuid.get(item.target.nodeUuid);

                if (target?.category === 'nodegraph') {
                    resolveOwnerPorts(target);
                }

                const targetInput = target?.inputs.find((i) => this.getPortKeyFromInput(i) === item.target.portKey);
                const saved = savedInputs.get(item.key);

                return {
                    id: `${owner.nodeId}_in_${index}`,
                    name: item.key,
                    type: targetInput?.type ?? saved?.type ?? 'Any',
                    value: saved?.value ?? targetInput?.value ?? null,
                    connected: saved?.connected ?? false,
                    attributes: { portKey: item.key },
                };
            });

            owner.outputs = iface.outputs.map((item, index): NodeOutput => {
                const source = child.nodeByUuid.get(item.source.nodeUuid);

                if (source?.category === 'nodegraph') {
                    resolveOwnerPorts(source);
                }

                const sourceOutput = source?.outputs.find((o) => this.getPortKeyFromOutput(o) === item.source.portKey);

                return {
                    id: `${owner.nodeId}_out_${index}`,
                    name: item.key,
                    type: sourceOutput?.type ?? 'Any',
                    connections: [],
                    attributes: { portKey: item.key },
                };
            });
        };

        for (const b of built.values()) {
            for (const node of b.nodes.values()) {
                if (node.category === 'nodegraph') {
                    resolveOwnerPorts(node);
                }
            }
        }

        // Phase 3: connections and graph objects.
        const nextDomainGraphs = new Map<NodeGraphDomain, Map<string, NodeGraph>>();

        for (const b of built.values()) {
            const graph = this.buildGraph(b.doc, b.nodes, b.nodeByUuid);
            const map = nextDomainGraphs.get(b.doc.domain as NodeGraphDomain) ?? new Map<string, NodeGraph>();

            map.set(b.doc.objectUuid, graph);
            nextDomainGraphs.set(b.doc.domain as NodeGraphDomain, map);
        }

        this.domainGraphsMap = nextDomainGraphs;

        // The global Geometry graph is mandatory application infrastructure.
        // Persisted documents are allowed to contain zero graphs.
        this.ensureGraph('Geometry', this.GLOBAL_GEOMETRY_ID, 'Geometry Graph');

        this.reseedRuntimeCounters();
        this.reindexAllNodes();
        this.touchDocument();
    }

    private buildGraph(doc: PersistedGraph, nodes: Map<number, Node>, nodeByUuid: Map<string, Node>): NodeGraph {
        const inputByNodeUuidAndKey = new Map<string, Map<string, NodeInput>>();
        const outputByNodeUuidAndKey = new Map<string, Map<string, NodeOutput>>();

        for (const node of nodeByUuid.values()) {
            inputByNodeUuidAndKey.set(
                node.uuid,
                new Map(node.inputs.map((i) => [this.getPortKeyFromInput(i), i] as const)),
            );
            outputByNodeUuidAndKey.set(
                node.uuid,
                new Map(node.outputs.map((o) => [this.getPortKeyFromOutput(o), o] as const)),
            );
        }

        const connections = new Map<number, NodeConnection>();

        for (const c of doc.connections) {
            const fromNode = nodeByUuid.get(c.fromNodeUuid);
            const toNode = nodeByUuid.get(c.toNodeUuid);
            const fromOutput = outputByNodeUuidAndKey.get(c.fromNodeUuid)?.get(c.fromPortKey);
            const toInput = inputByNodeUuidAndKey.get(c.toNodeUuid)?.get(c.toPortKey);

            if (!fromNode || !toNode || !fromOutput || !toInput) {
                console.warn('[GraphCoreService] Dropping unresolved connection on import', c);
                continue;
            }

            const connectionId = this.generateConnectionId();

            connections.set(connectionId, {
                uuid: c.uuid,
                connectionId,
                fromNodeUuid: fromNode.uuid,
                fromNodeId: fromNode.nodeId,
                toNodeUuid: toNode.uuid,
                toNodeId: toNode.nodeId,
                fromOutputId: fromOutput.id,
                toInputId: toInput.id,
                type: 'default',
                fromPortKey: c.fromPortKey,
                toPortKey: c.toPortKey,
            });
        }

        return {
            id: doc.graphUuid,
            name: 'Graph',
            type: doc.domain as NodeGraphDomain,
            nodes,
            connections,
            selectedNodes: new Set(),
            selectedConnections: new Set(),
            displayNodeId: doc.displayNodeUuid != null ? (nodeByUuid.get(doc.displayNodeUuid)?.nodeId ?? null) : null,
            parentGraphId: doc.parentGraphId ?? null,
            ownerNodeUuid: doc.ownerNodeUuid ?? null,
            interface: structuredClone(doc.interface ?? { inputs: [], outputs: [] }),
        };
    }

    getDomainCategories(domain: NodeGraphDomain): CategorySchema[] {
        this.ensureSchemaLoaded();
        return this.schemaDomainsByName.get(domain)?.categories ?? [];
    }

    private resolveCategoryName(domain: NodeGraphDomain, categoryRef: number | undefined): string {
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

    findNodeDefByName(domain: NodeGraphDomain, label: string): WasmNodeDef | undefined {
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

    getNodeDef(node: Node): WasmNodeDef | undefined {
        this.ensureSchemaLoaded();
        return this.schemaIndexByNumericId.get(Number(node.nodeDefId));
    }

    /** True if ANY output port of the node has data_type === outputType. O(outputs). */
    nodeHasOutputType(node: Node, outputType: string): boolean {
        return node.outputs.some((o) => o.type === outputType);
    }

    /** First output port matching outputType, or null. */
    getFirstOutputOfType(node: Node, outputType: string): NodeOutput | null {
        return node.outputs.find((o) => o.type === outputType) ?? null;
    }

    /** First input port matching inputType, or null. */
    getFirstInputOfType(node: Node, inputType: string): NodeInput | null {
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

    private normalizeConnection(graph: NodeGraph, connection: NodeConnection): NodeConnection {
        const fromNode = graph.nodes.get(connection.fromNodeId);
        const toNode = graph.nodes.get(connection.toNodeId);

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

    createNode(
        domain: NodeGraphDomain,
        wasmNodeDefId: number,
        position: NodePosition,
        attributes: Record<string, any> = {},
        kind: NodeKind,
    ): Node {
        this.ensureSchemaLoaded();

        const def = this.schemaIndexByNumericId.get(wasmNodeDefId);

        if (!def) {
            throw new Error('[GraphCoreService] Schema node id not found: ' + wasmNodeDefId);
        }

        const nodeId = this.generateNodeId();
        const label = def.metadata?.label ?? `node_${wasmNodeDefId}`;
        const category = this.resolveCategoryName(domain, def.metadata?.category);

        const inputs: NodeInput[] = (def.signature?.inputs ?? []).map((input, index) => ({
            id: `${nodeId}_in_${index}`,
            name: input.name,
            type: input.data_type ?? 'Any',
            value: this.extractDefaultFromPort(input),
            connected: false,
            attributes: {
                ...(input.attributes ?? {}),
                portKey: input.name,
            },
            widget: input.widget ?? 'text',
            options: input.options ?? [],
        }));

        const outputs: NodeOutput[] = (def.signature?.outputs ?? []).map((output, index) => ({
            id: `${nodeId}_out_${index}`,
            name: output.name,
            type: output.data_type ?? 'Any',
            connections: [],
            attributes: {
                portKey: output.name,
            },
        }));

        return {
            uuid: this.generateNodeUuid(),
            nodeId,
            nodeDefId: String(wasmNodeDefId),
            name: label,
            kind,
            category,
            position,
            inputs,
            outputs,
            subgraphId: null,
            collapsed: false,
            attributes,
        };
    }

    addNodeToGraph(domain: NodeGraphDomain, objectUuid: string | null, node: Node): void {
        if (!objectUuid) {
            return;
        }

        const graph = this.ensureGraph(domain, objectUuid);
        const next = this.cloneGraph(graph);

        next.nodes.set(node.nodeId, node);

        this.getDomainGraphsMap(domain).set(objectUuid, next);

        this.indexNode(node);
        this.touchDocument();
    }

    updateNodeInGraph(domain: NodeGraphDomain, objectUuid: string | null, nodeId: number, node: Node): boolean {
        if (!objectUuid) {
            return false;
        }

        const graph = this.getGraphForObject(domain, objectUuid);
        if (!graph) {
            return false;
        }

        const next = this.cloneGraph(graph);
        next.nodes.set(node.nodeId, node);

        this.getDomainGraphsMap(domain).set(objectUuid, next);
        this.touchDocument();

        return true;
    }

    removeNodeFromGraph(domain: NodeGraphDomain, objectUuid: string | null, nodeId: number): void {
        if (!objectUuid) {
            return;
        }

        const graph = this.getGraphForObject(domain, objectUuid);
        if (!graph) {
            return;
        }

        const node = graph.nodes.get(nodeId);
        if (!node) {
            return;
        }

        const next = this.cloneGraph(graph);
        next.nodes.delete(nodeId);
        next.selectedNodes.delete(nodeId);

        this.getDomainGraphsMap(domain).set(objectUuid, next);
        this.touchDocument();

        if (node) {
            this.unindexNode(node);
        }
    }

    selectNodeInGraph(
        domain: NodeGraphDomain,
        objectUuid: string | null,
        nodeId: number,
        addToSelection: boolean,
    ): void {
        if (!objectUuid) {
            return;
        }

        const graph = this.getGraphForObject(domain, objectUuid);

        if (!graph || !graph.nodes.has(nodeId)) {
            return;
        }

        const next = this.cloneGraph(graph);

        if (!addToSelection) {
            next.selectedNodes.clear();
            next.selectedConnections.clear();
        }

        next.selectedNodes.add(nodeId);
        this.getDomainGraphsMap(domain).set(objectUuid, next);
        this.touchDocument();
    }

    selectNodesInGraph(
        domain: NodeGraphDomain,
        objectUuid: string | null,
        nodeIds: readonly number[],
        additive = false,
    ): boolean {
        if (!objectUuid) {
            return false;
        }

        const graph = this.getGraphForObject(domain, objectUuid);

        if (!graph) {
            return false;
        }

        const validIds = new Set(nodeIds.filter((id) => graph.nodes.has(id)));

        const next = this.cloneGraph(graph);

        if (!additive) {
            next.selectedNodes.clear();
            next.selectedConnections.clear();
        }

        for (const id of validIds) {
            next.selectedNodes.add(id);
        }

        const sameNodes =
            next.selectedNodes.size === graph.selectedNodes.size &&
            [...next.selectedNodes].every((id) => graph.selectedNodes.has(id));

        const sameConnections =
            next.selectedConnections.size === graph.selectedConnections.size &&
            [...next.selectedConnections].every((id) => graph.selectedConnections.has(id));

        if (sameNodes && sameConnections) {
            return true;
        }

        this.getDomainGraphsMap(domain).set(objectUuid, next);
        this.touchDocument();

        return true;
    }

    clearSelectionInGraph(domain: NodeGraphDomain, objectUuid: string | null): boolean {
        return this.selectNodesInGraph(domain, objectUuid, [], false);
    }

    updateNodePositionInGraph(
        domain: NodeGraphDomain,
        objectUuid: string | null,
        nodeId: number,
        position: NodePosition,
    ): void {
        if (!objectUuid) {
            return;
        }

        const graph = this.getGraphForObject(domain, objectUuid);
        if (!graph) {
            return;
        }

        const node = graph.nodes.get(nodeId);
        if (!node) {
            return;
        }

        const next = this.cloneGraph(graph);
        const nextNode = next.nodes.get(nodeId);

        if (!nextNode) {
            return;
        }

        nextNode.position = position;

        this.getDomainGraphsMap(domain).set(objectUuid, next);
        this.touchDocument();
    }

    updateNodeInputValueInGraph(
        domain: NodeGraphDomain,
        objectUuid: string | null,
        nodeId: number,
        inputName: string,
        value: any,
    ): boolean {
        if (!objectUuid) {
            return false;
        }

        const graph = this.getGraphForObject(domain, objectUuid);
        if (!graph) {
            return false;
        }

        const node = graph.nodes.get(nodeId);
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
        const nextNodes = new Map(graph.nodes);
        nextNodes.set(nodeId, nextNode);

        const nextGraph = { ...graph, nodes: nextNodes };

        this.getDomainGraphsMap(domain).set(objectUuid, nextGraph);
        this.touchDocument();
        return true;
    }

    addConnectionToGraph(domain: NodeGraphDomain, objectUuid: string | null, connection: NodeConnection): void {
        if (!objectUuid) {
            return;
        }

        const graph = this.getGraphForObject(domain, objectUuid);
        if (!graph) {
            return;
        }

        const next = this.cloneGraph(graph);
        next.connections.set(connection.connectionId, this.normalizeConnection(next, connection));

        this.getDomainGraphsMap(domain).set(objectUuid, next);
        this.touchDocument();
    }

    removeConnectionFromGraph(domain: NodeGraphDomain, objectUuid: string | null, connectionId: number): void {
        if (!objectUuid) {
            return;
        }

        const graph = this.getGraphForObject(domain, objectUuid);
        if (!graph) {
            return;
        }

        const next = this.cloneGraph(graph);

        next.connections.delete(connectionId);

        this.getDomainGraphsMap(domain).set(objectUuid, next);
        this.touchDocument();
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
