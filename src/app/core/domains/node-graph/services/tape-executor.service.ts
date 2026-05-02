import { inject, Injectable } from '@angular/core';
import { WasmLoaderService } from '@services/core/wasm-loader.service';
import { GraphCoreService } from '@core/domains/node-graph/services/graph-core.service';
import { GraphTopologyService } from '@core/domains/node-graph/services/graph-topology.service';
import {
    GraphNode,
    NodeGraph,
    NodeGraphType,
    NONE,
    WasmConnection,
    WasmDataType,
    WasmNodeInputValue,
    WasmNodeInstance,
} from '@core/domains/node-graph/types/node-graph.types';

export type ExecTrigger = 'topology' | 'value' | 'selection';

type CompileCache = {
    graphHash: string;
    displayNodeId: number | null;
};

@Injectable({ providedIn: 'root' })
export class TapeExecutorService {
    private readonly wasmLoaderService = inject(WasmLoaderService);
    private readonly graphCoreService = inject(GraphCoreService);
    private readonly graphTopologyService = inject(GraphTopologyService);

    private cache: CompileCache | null = null;
    private displayNodeId: number | null = null;

    async execute(trigger: ExecTrigger): Promise<boolean> {
        if (!this.wasmLoaderService.isInitialized()) {
            return false;
        }

        const domain = this.graphCoreService.currentDomain();
        const uuid = this.resolveObjectUuid(domain);
        if (!uuid) {
            return false;
        }

        const graph = this.graphCoreService.getGraphForObject(domain, uuid) ?? this.graphCoreService.currentGraph;
        if (!graph || graph.nodes.size === 0) {
            return false;
        }

        const { sorted, hasCycle } = this.graphTopologyService.topoSort(graph);
        if (hasCycle) {
            console.error('[TapeExecutor] Cycle detected — refusing to compile');
            return false;
        }

        const reachable =
            this.displayNodeId !== null
                ? this.graphTopologyService.treeShakeToDisplayNode(graph, this.displayNodeId)
                : this.graphTopologyService.treeShake(graph, null);

        const active = sorted.filter((n) => reachable.has(n.nodeId));
        if (active.length === 0) {
            return false;
        }

        const graphHash = this.graphTopologyService.graphHash(graph);

        const needsCompile =
            trigger === 'topology' ||
            !this.cache ||
            this.cache.graphHash !== graphHash ||
            this.cache.displayNodeId !== this.displayNodeId;

        if (needsCompile) {
            if (!this.compile(active, graph)) {
                return false;
            }
            this.cache = { graphHash, displayNodeId: this.displayNodeId };
        }

        this.run();
        return true;
    }

    async patchAndRun(nodeId: number, port: number, value: any): Promise<void> {
        if (!this.wasmLoaderService.isInitialized()) {
            return;
        }

        const node = this.graphCoreService.currentGraph.nodes.get(nodeId);
        const inputType = node?.inputs[port]?.type as WasmDataType | undefined;
        const coercedValue = this.coerceValue(value, inputType);

        const patched: boolean = this.wasmLoaderService.patchNodeValue(nodeId, port, JSON.stringify(coercedValue));

        if (!patched) {
            await this.execute('topology');
            return;
        }

        try {
            this.run();
        } catch (e) {
            console.error('[TapeExecutor] run_tape failed', e);
        }
    }

    setDisplayNode(nodeId: number): void {
        this.displayNodeId = nodeId;
        this.wasmLoaderService.setDisplayNode(nodeId);
        this.invalidate();
        void this.execute('topology');
    }

    getDisplayNodeId(): number | null {
        return this.displayNodeId;
    }

    invalidate(): void {
        this.cache = null;
    }

    private compile(active: GraphNode[], graph: NodeGraph): boolean {
        const graphJson = this.serialize(active, graph);
        try {
            this.wasmLoaderService.compileGraph(graphJson);
            return true;
        } catch (e) {
            console.error('[TapeExecutor] compile_graph failed', e);
            return false;
        }
    }

    private run(): void {
        try {
            this.wasmLoaderService.runTape();
        } catch (e) {
            console.error('[TapeExecutor] run_tape failed', e);
        }
    }

    private serialize(activeNodes: GraphNode[], graph: NodeGraph): string {
        const wasmNodes: WasmNodeInstance[] = [];

        for (const node of activeNodes) {
            const defNumeric = this.resolveDefId(node.nodeDefId);
            const inputs: WasmNodeInputValue[] = [];

            for (const [index, inp] of node.inputs.entries()) {
                if (!inp.connected && inp.value !== null && inp.value !== undefined) {
                    inputs.push({ port: index, value: inp.value });
                }
            }

            wasmNodes.push({
                id: node.nodeId,
                def_id: defNumeric,
                object_handle: this.wasmLoaderService.getObjectForNode(node.nodeId) ?? NONE,
                inputs,
            });
        }

        const wasmConns: WasmConnection[] = [];
        for (const conn of graph.connections.values()) {
            const fromNode = graph.nodes.get(conn.fromNodeId);
            const toNode = graph.nodes.get(conn.toNodeId);
            if (!fromNode || !toNode) {
                continue;
            }

            const fromPort = fromNode.outputs.findIndex((o) => o.id === conn.fromOutputId);
            const toPort = toNode.inputs.findIndex((i) => i.id === conn.toInputId);
            if (fromPort < 0 || toPort < 0) {
                continue;
            }

            wasmConns.push({
                from_node: fromNode.nodeId,
                from_port: fromPort,
                to_node: toNode.nodeId,
                to_port: toPort,
            });
        }

        return JSON.stringify({ nodes: wasmNodes, connections: wasmConns });
    }

    private coerceValue(value: any, type: WasmDataType | undefined): unknown {
        switch (type) {
            case WasmDataType.Float:
                return Number(value);
            case WasmDataType.Int:
                return Math.trunc(Number(value));
            case WasmDataType.Bool:
                return value === true || value === 'true' || value === 1;
            case WasmDataType.Vec3:
                return Array.isArray(value) ? value.map(Number) : [0, 0, 0];
            default:
                return value;
        }
    }

    private resolveObjectUuid(domain: NodeGraphType): string | null {
        if (domain === 'Geometry') {
            return this.graphCoreService.GLOBAL_GEOMETRY_ID;
        }
        return this.graphCoreService.currentObjectUuid;
    }

    private resolveDefId(nodeDefId: string): number {
        const n = Number(nodeDefId);
        return Number.isFinite(n) && n > 0 ? n : 0;
    }
}
