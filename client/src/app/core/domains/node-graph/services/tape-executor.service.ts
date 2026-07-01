import { effect, inject, Injectable, signal, untracked } from '@angular/core';
import { WasmLoaderService } from '@services/core/wasm-loader.service';
import { GraphCoreService } from '@core/domains/node-graph/services/graph-core.service';
import { GraphTopologyService } from '@core/domains/node-graph/services/graph-topology.service';
import {
    GraphNode,
    NodeConnection,
    NodeGraph,
    NodeGraphType,
    NONE,
    WasmConnection,
    WasmDataType,
    WasmNodeInputValue,
    WasmNodeInstance,
} from '@core/domains/node-graph/types/node-graph.types';
import { ViewportExecutionContextService } from '@core/workspace/services/viewport-context.service';

export type ExecTrigger = 'topology' | 'value' | 'selection';

type CompileCache = {
    key: string;
    graphHash: string;
    displayNodeId: number | null;
};

@Injectable({ providedIn: 'root' })
export class TapeExecutorService {
    private readonly wasmLoaderService = inject(WasmLoaderService);
    private readonly graphCoreService = inject(GraphCoreService);
    private readonly graphTopologyService = inject(GraphTopologyService);
    private readonly viewportContextService = inject(ViewportExecutionContextService);

    private cache: CompileCache | null = null;

    readonly displayNodeId = signal<number | null>(null);

    constructor() {
        effect(() => {
            const nodeId = this.graphCoreService.lastCreatedNodeId();
            if (nodeId === null) {
                return;
            }
            untracked(() => {
                if (this.graphCoreService.currentDomain() !== 'Geometry') {
                    this.setDisplayNode(nodeId);
                }
                void this.execute('topology');
            });
        });
    }

    setDisplayNode(nodeId: number | null): void {
        this.displayNodeId.set(nodeId);
        this.cache = null;

        if (this.wasmLoaderService.isInitialized()) {
            this.wasmLoaderService.setDisplayNode(nodeId ?? NONE);
        }
    }

    clearDisplayNode(): void {
        this.setDisplayNode(null);
    }

    isDisplayNode(nodeId: number): boolean {
        return this.displayNodeId() === nodeId;
    }

    getDisplayNode(): number | null {
        return this.displayNodeId();
    }

    async execute(trigger: ExecTrigger): Promise<boolean> {
        if (!this.wasmLoaderService.isInitialized()) {
            return false;
        }

        this.syncDisplayNode();

        const domain = this.graphCoreService.currentDomain();
        const uuid = this.resolveObjectUuid(domain);
        if (!uuid) {
            return false;
        }

        const key = `${domain}:${uuid}`;

        const graph = this.graphCoreService.getGraphForObject(domain, uuid) ?? this.graphCoreService.currentGraph;
        if (!graph || graph.nodes.size === 0) {
            return false;
        }

        const { sorted, hasCycle } = this.graphTopologyService.topoSort(graph);
        if (hasCycle) {
            console.error('[TapeExecutor] Cycle detected — refusing to compile');
            return false;
        }

        const currentDisplayNodeId = this.displayNodeId();

        const reachable =
            currentDisplayNodeId !== null
                ? this.graphTopologyService.treeShakeToDisplayNode(graph, currentDisplayNodeId)
                : this.graphTopologyService.treeShake(graph, null);

        const active = sorted.filter((n) => reachable.has(n.nodeId));
        if (active.length === 0) {
            return false;
        }

        const activeIds = new Set(active.map((n) => n.nodeId));
        const activeConnections = [...graph.connections.values()].filter(
            (c) => activeIds.has(c.fromNodeId) && activeIds.has(c.toNodeId),
        );

        const activeGraph: NodeGraph = {
            ...graph,
            nodes: new Map(active.map((n) => [n.nodeId, n])),
            connections: new Map(activeConnections.map((c) => [c.connectionId, c])),
        };

        const graphHash = this.graphTopologyService.graphHash(activeGraph);

        const needsCompile =
            trigger === 'topology' ||
            !this.cache ||
            this.cache.key !== key ||
            this.cache.graphHash !== graphHash ||
            this.cache.displayNodeId !== currentDisplayNodeId;

        if (needsCompile) {
            if (!this.compile(active, activeConnections)) {
                return false;
            }
            this.cache = { key, graphHash, displayNodeId: currentDisplayNodeId };
        }

        this.run();
        return true;
    }

    async patchAndRun(nodeId: number, port: number, value: any): Promise<void> {
        if (!this.wasmLoaderService.isInitialized()) {
            return;
        }

        this.syncDisplayNode();

        const domain = this.graphCoreService.currentDomain();
        const uuid = this.resolveObjectUuid(domain);
        const key = uuid ? `${domain}:${uuid}` : null;

        if (!key || !this.cache || this.cache.key !== key) {
            await this.execute('topology');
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

    invalidate(): void {
        this.cache = null;
    }

    private syncDisplayNode(): void {
        if (!this.wasmLoaderService.isInitialized()) {
            return;
        }
        this.wasmLoaderService.setDisplayNode(this.displayNodeId() ?? NONE);
    }

    private compile(activeNodes: GraphNode[], activeConnections: NodeConnection[]): boolean {
        const graphJson = this.serialize(activeNodes, activeConnections);
        try {
            this.wasmLoaderService.compileGraph(graphJson);
            return true;
        } catch (e) {
            console.error('[TapeExecutor] compile_graph failed', e);
            return false;
        }
    }

    private run(): void {
        const viewportId = this.viewportContextService.getViewportId();
        try {
            this.wasmLoaderService.runTape(viewportId);
        } catch (e) {
            console.error('[TapeExecutor] run_tape failed', e);
        }
    }

    private serialize(activeNodes: GraphNode[], activeConnections: NodeConnection[]): string {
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
                metadata: node.attributes ?? null,
                inputs,
            });
        }

        const wasmConns: WasmConnection[] = [];
        for (const conn of activeConnections) {
            const fromNode = activeNodes.find((n) => n.nodeId === conn.fromNodeId);
            const toNode = activeNodes.find((n) => n.nodeId === conn.toNodeId);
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
