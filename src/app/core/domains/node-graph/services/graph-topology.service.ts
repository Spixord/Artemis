import { Injectable } from '@angular/core';
import { GraphNode, NodeGraph } from '@core/domains/node-graph/types/node-graph.types';

export type TopoResult = {
    sorted: GraphNode[];
    hasCycle: boolean;
};

@Injectable({ providedIn: 'root' })
export class GraphTopologyService {
    /** Kahn's algorithm. Sources first, sinks last. */
    topoSort(graph: NodeGraph): TopoResult {
        const inDegree = new Map<number, number>();
        const outEdges = new Map<number, number[]>();
        const idToNode = new Map<number, GraphNode>();

        for (const node of graph.nodes.values()) {
            inDegree.set(node.nodeId, 0);
            outEdges.set(node.nodeId, []);
            idToNode.set(node.nodeId, node);
        }

        for (const conn of graph.connections.values()) {
            inDegree.set(conn.toNodeId, (inDegree.get(conn.toNodeId) ?? 0) + 1);
            outEdges.get(conn.fromNodeId)?.push(conn.toNodeId);
        }

        const queue = [...inDegree.entries()].filter(([, d]) => d === 0).map(([id]) => id);
        const sorted: GraphNode[] = [];

        while (queue.length > 0) {
            const id = queue.shift()!;
            const node = idToNode.get(id);

            if (node) {
                sorted.push(node);
            }

            for (const toId of outEdges.get(id) ?? []) {
                const d = (inDegree.get(toId) ?? 1) - 1;
                inDegree.set(toId, d);
                if (d === 0) {
                    queue.push(toId);
                }
            }
        }

        return { sorted, hasCycle: sorted.length < graph.nodes.size };
    }

    /**
     * Backward BFS from sink nodes.
     * Nodes not in the returned set have no path to any output, safe to exclude.
     * Sink = no outgoing connections OR category === 'Output'.
     */
    treeShake(graph: NodeGraph, extraRootNodeId: number | null): Set<number> {
        const hasOutgoing = new Set<number>();
        const inEdges = new Map<number, number[]>();

        for (const node of graph.nodes.values()) {
            inEdges.set(node.nodeId, []);
        }
        for (const conn of graph.connections.values()) {
            hasOutgoing.add(conn.fromNodeId);
            inEdges.get(conn.toNodeId)!.push(conn.fromNodeId);
        }

        const queue: number[] = [];
        for (const node of graph.nodes.values()) {
            if (!hasOutgoing.has(node.nodeId) || node.category === 'Output') {
                queue.push(node.nodeId);
            }
        }

        if (extraRootNodeId !== null && graph.nodes.has(extraRootNodeId)) {
            queue.push(extraRootNodeId);
        }

        const reachable = new Set<number>();
        while (queue.length > 0) {
            const id = queue.shift()!;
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

        console.log(reachable);
        return reachable;
    }

    treeShakeToDisplayNode(graph: NodeGraph, displayNodeId: number): Set<number> {
        const inEdges = new Map<number, number[]>();
        for (const node of graph.nodes.values()) {
            inEdges.set(node.nodeId, []);
        }
        for (const conn of graph.connections.values()) {
            inEdges.get(conn.toNodeId)!.push(conn.fromNodeId);
        }

        const reachable = new Set<number>();
        const queue: number[] = [displayNodeId];

        while (queue.length > 0) {
            const id = queue.shift()!;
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

    /** Forward BFS — all nodes reachable from startNodeIds (inclusive). */
    descendants(graph: NodeGraph, startNodeIds: number[]): Set<number> {
        const outEdges = new Map<number, number[]>();
        for (const node of graph.nodes.values()) {
            outEdges.set(node.nodeId, []);
        }
        for (const conn of graph.connections.values()) {
            outEdges.get(conn.fromNodeId)!.push(conn.toNodeId);
        }

        const visited = new Set<number>(startNodeIds);
        const queue = [...startNodeIds];
        while (queue.length > 0) {
            const id = queue.shift()!;
            for (const toId of outEdges.get(id) ?? []) {
                if (!visited.has(toId)) {
                    visited.add(toId);
                    queue.push(toId);
                }
            }
        }
        return visited;
    }

    /** FNV-1a hash of graph topology + all input values. */
    graphHash(graph: NodeGraph): string {
        let s = '';
        for (const [id, node] of [...graph.nodes.entries()].sort(([a], [b]) => (a < b ? -1 : 1))) {
            s += `${id}:${node.nodeDefId}`;
            for (const inp of node.inputs) {
                s += `|${inp.name}=${JSON.stringify(inp.value)}`;
            }
            s += ';';
        }
        for (const conn of graph.connections.values()) {
            s += `${conn.fromNodeId}.${conn.fromOutputId}->${conn.toNodeId}.${conn.toInputId};`;
        }
        return fnv1a(s);
    }

    nodeValueHash(node: GraphNode): string {
        return fnv1a(node.inputs.map((i) => `${i.name}:${JSON.stringify(i.value)}`).join(','));
    }
}

function fnv1a(s: string): string {
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) {
        // eslint-disable-next-line no-bitwise
        h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
    }
    return h.toString(36);
}
