import { Injectable } from '@angular/core';
import { Node, NodeGraph } from '@core/domains/node-graph/types/node-graph.types';

export type TopoResult = {
    sorted: Node[];
    hasCycle: boolean;
};

export type DependencyEdge = {
    from: number;
    to: number;
};

@Injectable({ providedIn: 'root' })
export class GraphTopologyService {
    /**
     * Kahn's algorithm for one authoring graph.
     * Sources first, sinks last.
     */
    topoSort(graph: NodeGraph): TopoResult {
        const inDegree = new Map<number, number>();
        const outEdges = new Map<number, number[]>();
        const idToNode = new Map<number, Node>();

        for (const node of graph.nodes.values()) {
            inDegree.set(node.nodeId, 0);
            outEdges.set(node.nodeId, []);
            idToNode.set(node.nodeId, node);
        }

        for (const conn of graph.connections.values()) {
            if (
                !idToNode.has(conn.fromNodeId) ||
                !idToNode.has(conn.toNodeId)
            ) {
                continue;
            }

            inDegree.set(
                conn.toNodeId,
                inDegree.get(conn.toNodeId)! + 1
            );

            outEdges.get(conn.fromNodeId)!.push(conn.toNodeId);
        }

        const queue = [...inDegree.entries()]
            .filter(([, degree]) => degree === 0)
            .map(([id]) => id);

        const sorted: Node[] = [];
        let head = 0;

        while (head < queue.length) {
            const id = queue[head++]!;
            sorted.push(idToNode.get(id)!);

            for (const targetId of outEdges.get(id) ?? []) {
                const degree = inDegree.get(targetId)! - 1;
                inDegree.set(targetId, degree);

                if (degree === 0) {
                    queue.push(targetId);
                }
            }
        }

        return {
            sorted,
            hasCycle: sorted.length !== graph.nodes.size
        };
    }

    /**
     * Backward traversal from the authoring graph's sinks.
     *
     * Preserves the original behavior: every node with no outgoing
     * connection, every Output node, and extraRootNodeId is a root.
     */
    treeShake(
        graph: NodeGraph,
        extraRootNodeId: number | null
    ): Set<number> {
        const hasOutgoing = new Set<number>();
        const inEdges = new Map<number, number[]>();

        for (const node of graph.nodes.values()) {
            inEdges.set(node.nodeId, []);
        }

        for (const conn of graph.connections.values()) {
            hasOutgoing.add(conn.fromNodeId);

            inEdges.get(conn.toNodeId)?.push(conn.fromNodeId);
        }

        const queue: number[] = [];

        for (const node of graph.nodes.values()) {
            if (
                !hasOutgoing.has(node.nodeId) ||
                node.category === 'Output'
            ) {
                queue.push(node.nodeId);
            }
        }

        if (
            extraRootNodeId !== null &&
            graph.nodes.has(extraRootNodeId)
        ) {
            queue.push(extraRootNodeId);
        }

        const reachable = new Set<number>();
        let head = 0;

        while (head < queue.length) {
            const id = queue[head++]!;

            if (reachable.has(id)) {
                continue;
            }

            reachable.add(id);

            for (const fromId of inEdges.get(id) ?? []) {
                if (!reachable.has(fromId)) {
                    queue.push(fromId);
                }
            }
        }

        return reachable;
    }

    /**
     * Keeps a display node and all of its upstream dependencies.
     * Intended for a single authoring graph.
     */
    treeShakeToDisplayNode(
        graph: NodeGraph,
        displayNodeId: number
    ): Set<number> {
        const inEdges = new Map<number, number[]>();

        for (const node of graph.nodes.values()) {
            inEdges.set(node.nodeId, []);
        }

        for (const conn of graph.connections.values()) {
            inEdges.get(conn.toNodeId)?.push(conn.fromNodeId);
        }

        if (!graph.nodes.has(displayNodeId)) {
            throw new Error(
                `[GraphTopology] Display node ${displayNodeId} does not exist`
            );
        }

        const reachable = new Set<number>();
        const queue = [displayNodeId];
        let head = 0;

        while (head < queue.length) {
            const id = queue[head++]!;

            if (reachable.has(id)) {
                continue;
            }

            reachable.add(id);

            for (const fromId of inEdges.get(id) ?? []) {
                if (!reachable.has(fromId)) {
                    queue.push(fromId);
                }
            }
        }

        return reachable;
    }

    /**
     * Forward traversal from one or more nodes.
     */
    descendants(
        graph: NodeGraph,
        startNodeIds: number[]
    ): Set<number> {
        const outEdges = new Map<number, number[]>();

        for (const node of graph.nodes.values()) {
            outEdges.set(node.nodeId, []);
        }

        for (const conn of graph.connections.values()) {
            outEdges.get(conn.fromNodeId)?.push(conn.toNodeId);
        }

        const visited = new Set<number>();
        const queue: number[] = [];

        for (const id of startNodeIds) {
            if (graph.nodes.has(id) && !visited.has(id)) {
                visited.add(id);
                queue.push(id);
            }
        }

        let head = 0;

        while (head < queue.length) {
            const id = queue[head++]!;

            for (const targetId of outEdges.get(id) ?? []) {
                if (!visited.has(targetId)) {
                    visited.add(targetId);
                    queue.push(targetId);
                }
            }
        }

        return visited;
    }

    /**
     * Backward traversal over a flattened execution graph.
     *
     * Each edge means that `to` depends on `from`.
     * Only the specified roots and their upstream dependencies survive.
     */
    backwardReachableByEdges(
        nodeIds: readonly number[],
        edges: readonly DependencyEdge[],
        rootIds: readonly number[]
    ): Set<number> {
        const validIds = new Set(nodeIds);
        const inEdges = new Map<number, number[]>();

        for (const id of nodeIds) {
            if (inEdges.has(id)) {
                throw new Error(
                    `[GraphTopology] Duplicate node ID: ${id}`
                );
            }

            inEdges.set(id, []);
        }

        for (const edge of edges) {
            if (
                !validIds.has(edge.from) ||
                !validIds.has(edge.to)
            ) {
                throw new Error(
                    `[GraphTopology] Edge references a missing node: ` +
                    `${edge.from} -> ${edge.to}`
                );
            }

            inEdges.get(edge.to)!.push(edge.from);
        }

        const reachable = new Set<number>();
        const queue: number[] = [];

        for (const rootId of rootIds) {
            if (!validIds.has(rootId)) {
                throw new Error(
                    `[GraphTopology] Unknown tree-shaking root: ${rootId}`
                );
            }

            if (!reachable.has(rootId)) {
                reachable.add(rootId);
                queue.push(rootId);
            }
        }

        let head = 0;

        while (head < queue.length) {
            const id = queue[head++]!;

            for (const fromId of inEdges.get(id) ?? []) {
                if (!reachable.has(fromId)) {
                    reachable.add(fromId);
                    queue.push(fromId);
                }
            }
        }

        return reachable;
    }

    /**
     * Kahn's algorithm over a generic graph.
     *
     * Unlike topoSort(), this method works with the globally remapped
     * IDs and edges produced by GraphFlatteningService.
     */
    topologicalSortByEdges<T>(
        nodes: readonly T[],
        edges: readonly DependencyEdge[],
        getId: (node: T) => number
    ): T[] {
        const byId = new Map<number, T>();
        const inDegree = new Map<number, number>();
        const outEdges = new Map<number, number[]>();

        for (const node of nodes) {
            const id = getId(node);

            if (byId.has(id)) {
                throw new Error(
                    `[GraphTopology] Duplicate node ID: ${id}`
                );
            }

            byId.set(id, node);
            inDegree.set(id, 0);
            outEdges.set(id, []);
        }

        for (const edge of edges) {
            if (
                !byId.has(edge.from) ||
                !byId.has(edge.to)
            ) {
                throw new Error(
                    `[GraphTopology] Edge references a missing node: ` +
                    `${edge.from} -> ${edge.to}`
                );
            }

            outEdges.get(edge.from)!.push(edge.to);

            inDegree.set(
                edge.to,
                inDegree.get(edge.to)! + 1
            );
        }

        const queue = [...byId.keys()].filter(
            (id) => inDegree.get(id) === 0
        );

        const sorted: T[] = [];
        let head = 0;

        while (head < queue.length) {
            const id = queue[head++]!;
            sorted.push(byId.get(id)!);

            for (const targetId of outEdges.get(id)!) {
                const degree = inDegree.get(targetId)! - 1;
                inDegree.set(targetId, degree);

                if (degree === 0) {
                    queue.push(targetId);
                }
            }
        }

        if (sorted.length !== nodes.length) {
            throw new Error(
                '[GraphTopology] Cycle detected in execution graph'
            );
        }

        return sorted;
    }

    /**
     * FNV-1a hash of graph topology and all input values.
     */
    graphHash(graph: NodeGraph): string {
        let s = '';

        for (
            const [id, node] of [...graph.nodes.entries()]
            .sort(([a], [b]) => a - b)
            ) {
            s += `${id}:${node.nodeDefId}`;

            for (const input of node.inputs) {
                s += `|${input.name}=${JSON.stringify(input.value)}`;
            }

            s += ';';
        }

        for (
            const conn of [...graph.connections.values()]
            .sort((a, b) => a.connectionId - b.connectionId)
            ) {
            s +=
                `${conn.fromNodeId}.${conn.fromOutputId}` +
                `->${conn.toNodeId}.${conn.toInputId};`;
        }

        return fnv1a(s);
    }

    nodeValueHash(node: Node): string {
        return fnv1a(
            node.inputs
                .map(
                    (input) =>
                        `${input.name}:${JSON.stringify(input.value)}`
                )
                .join(',')
        );
    }
}

function fnv1a(s: string): string {
    let hash = 0x811c9dc5;

    for (let i = 0; i < s.length; i++) {
        // eslint-disable-next-line no-bitwise
        hash = Math.imul(hash ^ s.charCodeAt(i), 0x01000193) >>> 0;
    }

    return hash.toString(36);
}
