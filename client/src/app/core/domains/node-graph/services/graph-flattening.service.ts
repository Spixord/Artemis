import { inject, Injectable } from '@angular/core';

import {
    Node,
    NodeGraph,
    NodeGraphDomain,
    NodeGraphInterfaceInput,
    NodeGraphInterfaceOutput,
    WasmConnection,
    WasmGraphScope,
    WasmNodeInputValue,
    WasmNodeInstance,
} from '../types/node-graph.types';

import { GraphTopologyService } from './graph-topology.service';

export type FlatEndpoint = {
    nodeId: number;
    port: number;
};

export type FlattenedExecutionGraph = {
    payload: {
        nodes: WasmNodeInstance[];
        connections: WasmConnection[];
        scopes: WasmGraphScope[] | null;
    };

    /**
     * Runtime ID of the resolved root display node.
     * Null means no display node is selected.
     */
    displayNodeId: number | null;

    /**
     * Authoring graph key -> authoring node ID -> flattened node ID.
     *
     * Contains only nodes retained by tree shaking.
     */
    nodeIdsByGraph: Map<string, Map<number, number>>;

    /**
     * Authoring graph key -> authoring node ID -> input port index
     * -> flattened endpoint.
     *
     * Only unconnected, retained inputs are patchable.
     */
    inputEndpointsByGraph: Map<string, Map<number, Map<number, FlatEndpoint>>>;
};

type PortLike = {
    id: string;
    name: string;
    attributes?: Record<string, unknown>;
};

type GraphInfo = {
    key: string;
    graph: NodeGraph;
    depth: number;

    scope: WasmGraphScope | null;

    nodesById: Map<number, Node>;
    nodesByUuid: Map<string, Node>;

    ownersById: Map<number, Node>;
    childKeyByOwnerId: Map<number, string>;

    /**
     * Authoring node ID + input port index for each locally
     * connected input.
     */
    incomingInputKeys: Set<string>;
};

type FlatNode = {
    graphKey: string;
    node: Node;
    id: number;
};

type FlatConnection = {
    from: FlatEndpoint;
    to: FlatEndpoint;
};

type LiteralOverrideCandidate = {
    endpoint: FlatEndpoint;
    value: unknown;
    depth: number;
    origin: string;
};

type InputEndpointCandidate = {
    graphKey: string;
    nodeId: number;
    port: number;
    endpoint: FlatEndpoint;
};

@Injectable({ providedIn: 'root' })
export class GraphFlatteningService {
    private readonly graphTopologyService = inject(GraphTopologyService);

    /**
     * NONE is 0xffffffff. Therefore, allocate executable IDs only
     * from 1 through 0xfffffffe.
     */
    private readonly maxNodeId = 0xffff_fffe;

    flatten(
        domain: NodeGraphDomain,
        rootGraphKey: string,
        getGraph: (domain: NodeGraphDomain, graphKey: string) => NodeGraph | undefined,
        resolveDefId: (nodeDefId: string) => number,
    ): FlattenedExecutionGraph {
        const root = getGraph(domain, rootGraphKey);

        if (!root) {
            throw new Error(`[GraphFlattening] Root graph not found: ${domain}/${rootGraphKey}`);
        }

        const graphInfos = new Map<string, GraphInfo>();
        const visiting = new Set<string>();
        const visited = new Set<string>();

        /**
         * Collect and validate the graph ownership tree.
         *
         * A child graph must have one owner. Reusing the same child
         * graph under multiple owner nodes is rejected because the
         * graph model records a single parent/owner relationship.
         */
        const collectGraph = (
            graphKey: string,
            depth: number,
            expectedParent?: {
                graphKey: string;
                ownerUuid: string;
                ownerNodeId: number;
                ownerName: string;
            },
        ): void => {
            if (visiting.has(graphKey)) {
                throw new Error(`[GraphFlattening] Cyclic subgraph ownership at ${domain}/${graphKey}`);
            }

            if (visited.has(graphKey)) {
                throw new Error(`[GraphFlattening] Graph is referenced more than once: ${domain}/${graphKey}`);
            }

            const graph = getGraph(domain, graphKey);

            if (!graph) {
                throw new Error(`[GraphFlattening] Graph not found: ${domain}/${graphKey}`);
            }

            if (expectedParent && graph.parentGraphId && graph.parentGraphId !== expectedParent.graphKey) {
                throw new Error(`[GraphFlattening] Subgraph ${graphKey} declares a different parent`);
            }

            if (expectedParent && graph.ownerNodeUuid && graph.ownerNodeUuid !== expectedParent.ownerUuid) {
                throw new Error(`[GraphFlattening] Subgraph ${graphKey} declares a different owner`);
            }

            const nodesById = new Map<number, Node>();
            const nodesByUuid = new Map<string, Node>();
            const ownersById = new Map<number, Node>();
            const childKeyByOwnerId = new Map<number, string>();

            const sortedNodes = [...graph.nodes.values()].sort((a, b) => a.nodeId - b.nodeId);

            for (const node of sortedNodes) {
                if (nodesById.has(node.nodeId)) {
                    throw new Error(`[GraphFlattening] Duplicate local node ID ${node.nodeId} in ${graphKey}`);
                }

                if (nodesByUuid.has(node.uuid)) {
                    throw new Error(`[GraphFlattening] Duplicate node UUID ${node.uuid} in ${graphKey}`);
                }

                nodesById.set(node.nodeId, node);
                nodesByUuid.set(node.uuid, node);

                const isOwner = node.category === 'nodegraph';
                const hasSubgraphId = typeof node.subgraphId === 'string' && node.subgraphId.trim().length > 0;

                if (isOwner && !hasSubgraphId) {
                    throw new Error(`[GraphFlattening] Nodegraph owner ${node.uuid} does not reference a subgraph`);
                }

                if (!isOwner && hasSubgraphId) {
                    throw new Error(
                        `[GraphFlattening] Node ${node.uuid} has a subgraphId but is not a nodegraph owner`,
                    );
                }

                if (isOwner) {
                    ownersById.set(node.nodeId, node);
                    childKeyByOwnerId.set(node.nodeId, node.subgraphId!.trim());
                }
            }

            const scope: WasmGraphScope | null = expectedParent
                ? {
                      id: expectedParent.ownerNodeId,
                      name: expectedParent.ownerName,
                      parent: graphInfos.get(expectedParent.graphKey)?.scope?.id ?? null,
                  }
                : null;

            const info: GraphInfo = {
                key: graphKey,
                graph,
                depth,
                scope,
                nodesById,
                nodesByUuid,
                ownersById,
                childKeyByOwnerId,
                incomingInputKeys: new Set<string>(),
            };

            graphInfos.set(graphKey, info);
            visiting.add(graphKey);

            for (const owner of ownersById.values()) {
                const childKey = childKeyByOwnerId.get(owner.nodeId)!;

                const childGraph = getGraph(domain, childKey);

                if (!childGraph) {
                    throw new Error(`[GraphFlattening] Owner ${owner.uuid} references missing subgraph ${childKey}`);
                }

                collectGraph(childKey, depth + 1, {
                    graphKey,
                    ownerUuid: owner.uuid,
                    ownerNodeId: owner.nodeId,
                    ownerName: owner.name,
                });
            }

            visiting.delete(graphKey);
            visited.add(graphKey);
        };

        collectGraph(rootGraphKey, 0);

        const localPortKey = (nodeId: number, port: number): string => `${nodeId}:${port}`;

        const endpointKey = (endpoint: FlatEndpoint): string => `${endpoint.nodeId}:${endpoint.port}`;

        const getPortIndex = (ports: readonly PortLike[], key: string): number => {
            return ports.findIndex((port) => {
                const portKey = port.attributes?.['portKey'];

                return port.id === key || port.name === key || portKey === key;
            });
        };

        const requirePortIndex = (ports: readonly PortLike[], key: string, context: string): number => {
            const index = getPortIndex(ports, key);

            if (index < 0) {
                throw new Error(`[GraphFlattening] Missing port "${key}" in ${context}`);
            }

            return index;
        };

        /**
         * Validate every referenced child interface, including
         * interfaces that are not used by a parent connection.
         */
        for (const info of graphInfos.values()) {
            for (const owner of info.ownersById.values()) {
                const childKey = info.childKeyByOwnerId.get(owner.nodeId)!;

                const childInfo = graphInfos.get(childKey);

                if (!childInfo) {
                    throw new Error(`[GraphFlattening] Missing graph info for ${childKey}`);
                }

                const seenInputPorts = new Set<number>();

                for (const item of childInfo.graph.interface.inputs) {
                    const ownerPort = requirePortIndex(owner.inputs, item.key, `owner ${owner.uuid} input interface`);

                    if (seenInputPorts.has(ownerPort)) {
                        throw new Error(
                            `[GraphFlattening] Multiple interface inputs ` +
                                `map to owner port ${owner.uuid}:${ownerPort}`,
                        );
                    }

                    seenInputPorts.add(ownerPort);

                    const targetNode = childInfo.nodesByUuid.get(item.target.nodeUuid);

                    if (!targetNode) {
                        throw new Error(`[GraphFlattening] Input interface "${item.key}" references a missing node`);
                    }

                    requirePortIndex(targetNode.inputs, item.target.portKey, `interface input "${item.key}" target`);
                }

                const seenOutputPorts = new Set<number>();

                for (const item of childInfo.graph.interface.outputs) {
                    const ownerPort = requirePortIndex(owner.outputs, item.key, `owner ${owner.uuid} output interface`);

                    if (seenOutputPorts.has(ownerPort)) {
                        throw new Error(
                            `[GraphFlattening] Multiple interface outputs ` +
                                `map to owner port ${owner.uuid}:${ownerPort}`,
                        );
                    }

                    seenOutputPorts.add(ownerPort);

                    const sourceNode = childInfo.nodesByUuid.get(item.source.nodeUuid);

                    if (!sourceNode) {
                        throw new Error(`[GraphFlattening] Output interface "${item.key}" references a missing node`);
                    }

                    requirePortIndex(sourceNode.outputs, item.source.portKey, `interface output "${item.key}" source`);
                }
            }
        }

        /**
         * Validate authoring connections and record the locally
         * connected destination input ports.
         */
        for (const info of graphInfos.values()) {
            const connections = [...info.graph.connections.values()].sort((a, b) => a.connectionId - b.connectionId);

            for (const connection of connections) {
                const fromNode = info.nodesById.get(connection.fromNodeId);

                const toNode = info.nodesById.get(connection.toNodeId);

                if (!fromNode || !toNode) {
                    throw new Error(
                        `[GraphFlattening] Connection ` +
                            `${connection.connectionId} in ${info.key} ` +
                            `references a missing node`,
                    );
                }

                requirePortIndex(
                    fromNode.outputs,
                    connection.fromOutputId,
                    `connection ${connection.connectionId} source`,
                );

                const toPort = requirePortIndex(
                    toNode.inputs,
                    connection.toInputId,
                    `connection ${connection.connectionId} target`,
                );

                info.incomingInputKeys.add(localPortKey(toNode.nodeId, toPort));
            }
        }

        /**
         * Allocate globally unique runtime IDs for ordinary nodes only.
         * Owner nodes are authoring wrappers and are not executable.
         */
        const nodeIdsByGraph = new Map<string, Map<number, number>>();

        const flatNodes: FlatNode[] = [];
        const usedRuntimeIds = new Set<number>();

        for (const info of graphInfos.values()) {
            const idsForGraph = new Map<number, number>();
            nodeIdsByGraph.set(info.key, idsForGraph);

            const nodes = [...info.nodesById.values()].sort((a, b) => a.nodeId - b.nodeId);

            for (const node of nodes) {
                if (info.ownersById.has(node.nodeId)) {
                    continue;
                }

                // Authoring node IDs are session-unique, so they double as runtime IDs.
                const id = node.nodeId;

                if (id <= 0 || id > this.maxNodeId) {
                    throw new Error(`[GraphFlattening] Node ID ${id} is outside the executable range`);
                }

                if (usedRuntimeIds.has(id)) {
                    throw new Error(`[GraphFlattening] Duplicate node ID ${id} across graphs`);
                }

                usedRuntimeIds.add(id);
                idsForGraph.set(node.nodeId, id);

                flatNodes.push({ graphKey: info.key, node, id });
            }
        }

        const getFlatNodeId = (graphKey: string, node: Node): number => {
            const id = nodeIdsByGraph.get(graphKey)?.get(node.nodeId);

            if (id === undefined) {
                throw new Error(`[GraphFlattening] Node ${node.uuid} in ${graphKey} does not have an executable ID`);
            }

            return id;
        };

        const getChildInterfaceInput = (
            owner: Node,
            child: NodeGraph,
            ownerPortIndex: number,
        ): NodeGraphInterfaceInput => {
            const matches = child.interface.inputs.filter(
                (item) => getPortIndex(owner.inputs, item.key) === ownerPortIndex,
            );

            if (matches.length !== 1) {
                throw new Error(
                    `[GraphFlattening] Owner ${owner.uuid} input ` +
                        `${ownerPortIndex} maps to ${matches.length} ` +
                        `child interface inputs`,
                );
            }

            return matches[0]!;
        };

        const getChildInterfaceOutput = (
            owner: Node,
            child: NodeGraph,
            ownerPortIndex: number,
        ): NodeGraphInterfaceOutput => {
            const matches = child.interface.outputs.filter(
                (item) => getPortIndex(owner.outputs, item.key) === ownerPortIndex,
            );

            if (matches.length !== 1) {
                throw new Error(
                    `[GraphFlattening] Owner ${owner.uuid} output ` +
                        `${ownerPortIndex} maps to ${matches.length} ` +
                        `child interface outputs`,
                );
            }

            return matches[0]!;
        };

        /**
         * Resolve an input port until an ordinary executable node
         * is reached. The path may pass through several owner nodes.
         */
        const resolveInputAtIndex = (
            graphKey: string,
            node: Node,
            portIndex: number,
            trail: Set<string> = new Set<string>(),
        ): FlatEndpoint => {
            const info = graphInfos.get(graphKey);

            if (!info) {
                throw new Error(`[GraphFlattening] Missing graph ${graphKey}`);
            }

            if (portIndex < 0 || portIndex >= node.inputs.length) {
                throw new Error(`[GraphFlattening] Invalid input index ${portIndex} on ${node.uuid}`);
            }

            const identity = `${graphKey}\u0000${node.uuid}\u0000input:${portIndex}`;

            if (trail.has(identity)) {
                throw new Error(
                    `[GraphFlattening] Cyclic input interface resolution at ${graphKey}/${node.uuid}:${portIndex}`,
                );
            }

            const nextTrail = new Set(trail);
            nextTrail.add(identity);

            if (!info.ownersById.has(node.nodeId)) {
                return {
                    nodeId: getFlatNodeId(graphKey, node),
                    port: portIndex,
                };
            }

            const childKey = info.childKeyByOwnerId.get(node.nodeId)!;

            const childInfo = graphInfos.get(childKey);

            if (!childInfo) {
                throw new Error(`[GraphFlattening] Missing child graph ${childKey}`);
            }

            const interfaceInput = getChildInterfaceInput(node, childInfo.graph, portIndex);

            const targetNode = childInfo.nodesByUuid.get(interfaceInput.target.nodeUuid);

            if (!targetNode) {
                throw new Error(`[GraphFlattening] Missing input target node ${interfaceInput.target.nodeUuid}`);
            }

            const targetPort = requirePortIndex(
                targetNode.inputs,
                interfaceInput.target.portKey,
                `input interface "${interfaceInput.key}"`,
            );

            return resolveInputAtIndex(childKey, targetNode, targetPort, nextTrail);
        };

        /**
         * Resolve an output port recursively until it reaches an
         * ordinary executable node.
         */
        const resolveOutputAtIndex = (
            graphKey: string,
            node: Node,
            portIndex: number,
            trail: Set<string> = new Set<string>(),
        ): FlatEndpoint => {
            const info = graphInfos.get(graphKey);

            if (!info) {
                throw new Error(`[GraphFlattening] Missing graph ${graphKey}`);
            }

            if (portIndex < 0 || portIndex >= node.outputs.length) {
                throw new Error(`[GraphFlattening] Invalid output index ${portIndex} on ${node.uuid}`);
            }

            const identity = `${graphKey}\u0000${node.uuid}\u0000output:${portIndex}`;

            if (trail.has(identity)) {
                throw new Error(
                    `[GraphFlattening] Cyclic output interface resolution ` +
                        `at ${graphKey}/${node.uuid}:${portIndex}`,
                );
            }

            const nextTrail = new Set(trail);
            nextTrail.add(identity);

            if (!info.ownersById.has(node.nodeId)) {
                return {
                    nodeId: getFlatNodeId(graphKey, node),
                    port: portIndex,
                };
            }

            const childKey = info.childKeyByOwnerId.get(node.nodeId)!;

            const childInfo = graphInfos.get(childKey);

            if (!childInfo) {
                throw new Error(`[GraphFlattening] Missing child graph ${childKey}`);
            }

            const interfaceOutput = getChildInterfaceOutput(node, childInfo.graph, portIndex);

            const sourceNode = childInfo.nodesByUuid.get(interfaceOutput.source.nodeUuid);

            if (!sourceNode) {
                throw new Error(`[GraphFlattening] Missing output source node ${interfaceOutput.source.nodeUuid}`);
            }

            const sourcePort = requirePortIndex(
                sourceNode.outputs,
                interfaceOutput.source.portKey,
                `output interface "${interfaceOutput.key}"`,
            );

            return resolveOutputAtIndex(childKey, sourceNode, sourcePort, nextTrail);
        };

        /**
         * Flatten all authored connections. Connections entering or
         * leaving an owner node are resolved through child interfaces.
         */
        const flatConnections: FlatConnection[] = [];
        const connectedInputKeys = new Set<string>();

        const addConnection = (from: FlatEndpoint, to: FlatEndpoint): void => {
            const key = endpointKey(to);

            if (connectedInputKeys.has(key)) {
                throw new Error(`[GraphFlattening] Multiple connections target flattened input ${key}`);
            }

            connectedInputKeys.add(key);
            flatConnections.push({ from, to });
        };

        for (const info of graphInfos.values()) {
            const connections = [...info.graph.connections.values()].sort((a, b) => a.connectionId - b.connectionId);

            for (const connection of connections) {
                const fromNode = info.nodesById.get(connection.fromNodeId)!;

                const toNode = info.nodesById.get(connection.toNodeId)!;

                const fromPort = requirePortIndex(
                    fromNode.outputs,
                    connection.fromOutputId,
                    `connection ${connection.connectionId} source`,
                );

                const toPort = requirePortIndex(
                    toNode.inputs,
                    connection.toInputId,
                    `connection ${connection.connectionId} target`,
                );

                const from = resolveOutputAtIndex(info.key, fromNode, fromPort);

                const to = resolveInputAtIndex(info.key, toNode, toPort);

                addConnection(from, to);
            }
        }

        /**
         * Forward default values from unconnected owner inputs.
         *
         * Candidate priority is based on hierarchy depth: an outer
         * owner's explicit value overrides the default of an inner
         * owner when both resolve to the same executable input.
         */
        const overrideCandidatesByEndpoint = new Map<string, LiteralOverrideCandidate[]>();

        for (const info of graphInfos.values()) {
            for (const owner of info.ownersById.values()) {
                const childKey = info.childKeyByOwnerId.get(owner.nodeId)!;

                const childInfo = graphInfos.get(childKey)!;

                for (const item of childInfo.graph.interface.inputs) {
                    const ownerPort = requirePortIndex(owner.inputs, item.key, `owner ${owner.uuid} input`);

                    if (info.incomingInputKeys.has(localPortKey(owner.nodeId, ownerPort))) {
                        // A parent connection supplies this input.
                        continue;
                    }

                    const value = owner.inputs[ownerPort].value;

                    if (value === null || value === undefined) {
                        continue;
                    }

                    const endpoint = resolveInputAtIndex(info.key, owner, ownerPort);

                    const key = endpointKey(endpoint);

                    const candidate: LiteralOverrideCandidate = {
                        endpoint,
                        value,
                        depth: info.depth,
                        origin: `${info.key}/${owner.nodeId}:${ownerPort}`,
                    };

                    const list = overrideCandidatesByEndpoint.get(key) ?? [];

                    list.push(candidate);
                    overrideCandidatesByEndpoint.set(key, list);
                }
            }
        }

        const inputOverrides = new Map<string, unknown>();

        for (const [key, candidates] of overrideCandidatesByEndpoint.entries()) {
            if (connectedInputKeys.has(key)) {
                throw new Error(`[GraphFlattening] Literal interface input conflicts with a connection at ${key}`);
            }

            const highestPriorityDepth = Math.min(...candidates.map((candidate) => candidate.depth));

            const preferred = candidates.filter((candidate) => candidate.depth === highestPriorityDepth);

            if (preferred.length !== 1) {
                throw new Error(
                    `[GraphFlattening] Multiple equally scoped literal ` +
                        `inputs target ${key}: ` +
                        preferred.map((candidate) => candidate.origin).join(', '),
                );
            }

            inputOverrides.set(key, preferred[0]!.value);
        }

        /**
         * Resolve the root display target into the flattened ID space.
         *
         * If the selected display node is an owner, it must expose output
         * interfaces that resolve to one unambiguous executable node.
         */
        let displayNodeId: number | null = null;

        if (root.displayNodeId !== null) {
            const displayNode = graphInfos.get(rootGraphKey)!.nodesById.get(root.displayNodeId);

            if (!displayNode) {
                throw new Error(`[GraphFlattening] Root display node ${root.displayNodeId} does not exist`);
            }

            if (!graphInfos.get(rootGraphKey)!.ownersById.has(displayNode.nodeId)) {
                displayNodeId = getFlatNodeId(rootGraphKey, displayNode);
            } else {
                const rootInfo = graphInfos.get(rootGraphKey)!;
                const childKey = rootInfo.childKeyByOwnerId.get(displayNode.nodeId)!;

                const childInfo = graphInfos.get(childKey)!;

                const endpoints = childInfo.graph.interface.outputs.map((item) => {
                    const ownerPort = requirePortIndex(
                        displayNode.outputs,
                        item.key,
                        `display owner ${displayNode.uuid} output`,
                    );

                    return resolveOutputAtIndex(rootGraphKey, displayNode, ownerPort);
                });

                const uniqueNodeIds = new Set(endpoints.map((endpoint) => endpoint.nodeId));

                if (uniqueNodeIds.size !== 1) {
                    throw new Error(
                        `[GraphFlattening] Display owner ` +
                            `${displayNode.uuid} resolves to ` +
                            `${uniqueNodeIds.size} executable nodes; ` +
                            `one is required`,
                    );
                }

                displayNodeId = [...uniqueNodeIds][0] ?? null;

                if (displayNodeId === null) {
                    throw new Error(`[GraphFlattening] Display owner ${displayNode.uuid} has no exposed output`);
                }
            }
        }

        /**
         * Choose execution roots.
         *
         * With a display target, retain that node and its dependencies.
         * Otherwise preserve the existing sink/Output behavior.
         */
        let executionRootIds: number[];

        if (displayNodeId !== null) {
            executionRootIds = [displayNodeId];
        } else {
            const hasOutgoing = new Set(flatConnections.map((connection) => connection.from.nodeId));

            executionRootIds = flatNodes
                .filter((entry) => !hasOutgoing.has(entry.id) || entry.node.category === 'Output')
                .map((entry) => entry.id);

            /**
             * A finite DAG always has a sink. If there are nodes but no
             * roots, the remaining graph is cyclic. Keep it so the global
             * sort can report the cycle instead of silently dropping it.
             */
            if (executionRootIds.length === 0 && flatNodes.length > 0) {
                executionRootIds = flatNodes.map((entry) => entry.id);
            }
        }

        const retainedNodeIds = this.graphTopologyService.backwardReachableByEdges(
            flatNodes.map((entry) => entry.id),
            flatConnections.map(({ from, to }) => ({
                from: from.nodeId,
                to: to.nodeId,
            })),
            executionRootIds,
        );

        const activeFlatNodes = flatNodes.filter((entry) => retainedNodeIds.has(entry.id));

        const activeConnections = flatConnections.filter(
            ({ from, to }) => retainedNodeIds.has(from.nodeId) && retainedNodeIds.has(to.nodeId),
        );

        /**
         * Record candidate authoring input -> runtime endpoint mappings.
         * The final pass excludes inputs driven by any flattened edge.
         */
        const inputEndpointCandidates: InputEndpointCandidate[] = [];

        for (const info of graphInfos.values()) {
            for (const node of info.nodesById.values()) {
                if (info.ownersById.has(node.nodeId)) {
                    const childKey = info.childKeyByOwnerId.get(node.nodeId)!;

                    const childInfo = graphInfos.get(childKey)!;

                    for (const item of childInfo.graph.interface.inputs) {
                        const ownerPort = requirePortIndex(node.inputs, item.key, `owner ${node.uuid} patch mapping`);

                        if (info.incomingInputKeys.has(localPortKey(node.nodeId, ownerPort))) {
                            continue;
                        }

                        inputEndpointCandidates.push({
                            graphKey: info.key,
                            nodeId: node.nodeId,
                            port: ownerPort,
                            endpoint: resolveInputAtIndex(info.key, node, ownerPort),
                        });
                    }

                    continue;
                }

                const flatNodeId = getFlatNodeId(info.key, node);

                for (let port = 0; port < node.inputs.length; port++) {
                    if (info.incomingInputKeys.has(localPortKey(node.nodeId, port))) {
                        continue;
                    }

                    inputEndpointCandidates.push({
                        graphKey: info.key,
                        nodeId: node.nodeId,
                        port,
                        endpoint: {
                            nodeId: flatNodeId,
                            port,
                        },
                    });
                }
            }
        }

        const inputEndpointsByGraph = new Map<string, Map<number, Map<number, FlatEndpoint>>>();

        for (const candidate of inputEndpointCandidates) {
            const { endpoint } = candidate;
            const key = endpointKey(endpoint);

            if (!retainedNodeIds.has(endpoint.nodeId) || connectedInputKeys.has(key)) {
                continue;
            }

            let graphMap = inputEndpointsByGraph.get(candidate.graphKey);

            if (!graphMap) {
                graphMap = new Map();
                inputEndpointsByGraph.set(candidate.graphKey, graphMap);
            }

            let nodeMap = graphMap.get(candidate.nodeId);

            if (!nodeMap) {
                nodeMap = new Map();
                graphMap.set(candidate.nodeId, nodeMap);
            }

            nodeMap.set(candidate.port, endpoint);
        }

        /**
         * Serialize only retained nodes.
         *
         * Connectivity is determined from the flattened connections,
         * not the authoring port's `connected` flag.
         */
        const wasmNodes: WasmNodeInstance[] = activeFlatNodes.map(({ node, id, graphKey }) => {
            const inputs: WasmNodeInputValue[] = [];

            for (let port = 0; port < node.inputs.length; port++) {
                const key = endpointKey({
                    nodeId: id,
                    port,
                });

                if (connectedInputKeys.has(key)) {
                    continue;
                }

                const overrideExists = inputOverrides.has(key);
                const value = overrideExists ? inputOverrides.get(key) : node.inputs[port]!.value;

                if (value !== null && value !== undefined) {
                    inputs.push({
                        port,
                        value,
                    });
                }
            }

            return {
                id,
                def_id: resolveDefId(node.nodeDefId),
                metadata: node.attributes ?? null,
                scope: graphInfos.get(graphKey)?.scope?.id ?? null,
                inputs,
            };
        });

        const wasmConnections: WasmConnection[] = activeConnections.map(({ from, to }) => ({
            from_node: from.nodeId,
            from_port: from.port,
            to_node: to.nodeId,
            to_port: to.port,
        }));

        const orderedNodes = this.graphTopologyService.topologicalSortByEdges(
            wasmNodes,
            activeConnections.map(({ from, to }) => ({
                from: from.nodeId,
                to: to.nodeId,
            })),
            (node) => node.id,
        );

        /**
         * Return mappings only for executable nodes retained by
         * tree shaking. Patching a pruned node must not target Rust.
         */
        const activeNodeIdsByGraph = new Map<string, Map<number, number>>();

        for (const [graphKey, idsForGraph] of nodeIdsByGraph) {
            const activeIds = new Map<number, number>();

            for (const [localNodeId, flatNodeId] of idsForGraph) {
                if (retainedNodeIds.has(flatNodeId)) {
                    activeIds.set(localNodeId, flatNodeId);
                }
            }

            activeNodeIdsByGraph.set(graphKey, activeIds);
        }

        const scopes: WasmGraphScope[] | null =
            domain === 'Geometry' ? [...graphInfos.values()].flatMap((info) => (info.scope ? [info.scope] : [])) : null;

        return {
            payload: {
                nodes: orderedNodes,
                connections: wasmConnections,
                scopes,
            },
            displayNodeId,
            nodeIdsByGraph: activeNodeIdsByGraph,
            inputEndpointsByGraph,
        };
    }
}
