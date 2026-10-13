import { computed, effect, inject, Injectable, untracked } from '@angular/core';
import { WasmLoaderService } from '@services/core/wasm/wasm-loader.service';
import { GraphCoreService } from '@core/domains/node-graph/services/graph-core.service';
import { GraphTopologyService } from '@core/domains/node-graph/services/graph-topology.service';
import {
    Node,
    NodeConnection,
    NodeGraph,
    NodeGraphDomain,
    NONE,
    WasmConnection,
    WasmDataType,
    WasmNodeInputValue,
    WasmNodeInstance,
} from '@core/domains/node-graph/types/node-graph.types';
import { ViewportExecutionContextService } from '@core/workspace/services/viewport-context.service';
import { GraphSessionService } from './graph-session.service';
import { ModeManagerService } from '@core/mode/services/mode-manager.service';
import { Mode } from '@core/mode/models/mode.model';
import { ObjectSelectionService } from '@services/selection/object-selection.service';
import { WasmSceneApiService } from '@services/core/wasm/api/wasm-scene-api.service';
import { WasmGraphApiService } from '@services/core/wasm/api/wasm-graph-api.service';

export type ExecTrigger = 'topology' | 'value' | 'selection';
export type ExecSource = 'graph' | 'viewport';

type CompileCache = {
    key: string;
    graphHash: string;
    displayNodeId: number | null;
};

@Injectable()
export class TapeExecutorService {
    private readonly wasmGraphApiService = inject(WasmGraphApiService);
    private readonly wasmSceneApiService = inject(WasmSceneApiService);
    private readonly wasmLoaderService = inject(WasmLoaderService);
    private readonly graphCoreService = inject(GraphCoreService);
    private readonly graphTopologyService = inject(GraphTopologyService);
    private readonly graphSessionService = inject(GraphSessionService);
    private readonly objectSelectionService = inject(ObjectSelectionService);
    private readonly modeManagerService = inject(ModeManagerService);
    private readonly viewportContextService = inject(ViewportExecutionContextService);

    private cache: CompileCache | null = null;

    readonly displayNodeId = computed<number | null>(() => {
        return this.graphSessionService.currentGraph.displayNodeId;
    });

    constructor() {
        effect(() => {
            this.graphCoreService.documentVersion();

            untracked(() => {
                this.invalidate();
            });
        });

        effect(() => {
            const nodeId = this.graphSessionService.lastCreatedNodeId();

            if (nodeId === null) {
                return;
            }

            untracked(() => {
                if (this.graphSessionService.currentDomain() !== 'Geometry') {
                    this.setDisplayNode(nodeId);
                }

                void this.execute('topology');
            });
        });
    }

    setDisplayNode(nodeId: number | null): void {
        if (!nodeId) {
            return;
        }

        const changed = this.graphSessionService.setDisplayNode(nodeId);

        if (!changed) {
            return;
        }

        this.wasmSceneApiService.setDisplayNode(nodeId);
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

    async execute(trigger: ExecTrigger, source: ExecSource = 'graph'): Promise<boolean> {
        if (!this.wasmLoaderService.isInitialized()) {
            return false;
        }

        const { domain, uuid } = this.resolveExecutionContext(source);

        if (!uuid) {
            return false;
        }

        const graph = this.graphCoreService.getGraphForObject(domain, uuid) ?? this.graphSessionService.currentGraph;

        if (!graph || graph.nodes.size === 0) {
            return false;
        }

        const { sorted, hasCycle } = this.graphTopologyService.topoSort(graph);

        if (hasCycle) {
            console.error('[TapeExecutor] Cycle detected — refusing to compile');
            return false;
        }

        const currentDisplayNodeId = graph.displayNodeId;

        const reachable =
            currentDisplayNodeId !== null
                ? this.graphTopologyService.treeShakeToDisplayNode(graph, currentDisplayNodeId)
                : this.graphTopologyService.treeShake(graph, null);

        const active = sorted.filter((node) => reachable.has(node.nodeId));

        if (active.length === 0) {
            return false;
        }

        const activeIds = new Set(active.map((node) => node.nodeId));

        const activeConnections = [...graph.connections.values()].filter(
            (connection) => activeIds.has(connection.fromNodeId) && activeIds.has(connection.toNodeId),
        );

        const activeGraph: NodeGraph = {
            ...graph,
            nodes: new Map(active.map((node) => [node.nodeId, node])),
            connections: new Map(activeConnections.map((connection) => [connection.connectionId, connection])),
        };

        const graphHash = this.graphTopologyService.graphHash(activeGraph);

        const key = `${domain}:${uuid}`;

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
        }

        this.cache = {
            key,
            graphHash,
            displayNodeId: currentDisplayNodeId,
        };

        this.run();

        return true;
    }

    async patchAndRun(nodeId: number, port: number, value: any): Promise<void> {
        if (!this.wasmLoaderService.isInitialized()) {
            return;
        }

        const domain = this.graphSessionService.currentDomain();
        const uuid = this.resolveObjectUuid(domain);

        const graph = uuid
            ? this.graphCoreService.getGraphForObject(domain, uuid)
            : this.graphSessionService.currentGraph;

        if (!graph) {
            return;
        }

        const node = graph.nodes.get(nodeId);
        const inputType = node?.inputs[port]?.type as WasmDataType | undefined;

        const coercedValue = this.coerceValue(value, inputType);

        const patched = this.wasmGraphApiService.patchNodeValue(nodeId, port, JSON.stringify(coercedValue));

        if (!patched) {
            await this.execute('topology');
            return;
        }

        try {
            const displayNodeId = graph.displayNodeId;

            this.run();
        } catch (e) {
            console.error('[TapeExecutor] run_tape failed', e);
        }
    }

    invalidate(): void {
        this.cache = null;
    }

    private compile(activeNodes: Node[], activeConnections: NodeConnection[]): boolean {
        const graphJson = this.serialize(activeNodes, activeConnections);
        try {
            this.wasmGraphApiService.compileGraph(graphJson);
            return true;
        } catch (e) {
            console.error('[TapeExecutor] compile_graph failed', e);
            return false;
        }
    }

    private run(): void {
        const viewportId = this.viewportContextService.getViewportId();
        try {
            this.wasmGraphApiService.runTape(viewportId);
        } catch (e) {
            console.error('[TapeExecutor] run_tape failed', e);
        }
    }

    private serialize(activeNodes: Node[], activeConnections: NodeConnection[]): string {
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

    private resolveExecutionContext(source: ExecSource): {
        domain: NodeGraphDomain;
        uuid: string | null;
    } {
        if (source === 'viewport') {
            const domain: NodeGraphDomain = this.modeManagerService.isMode(Mode.EDIT) ? 'Modeling' : 'Geometry';

            if (domain === 'Geometry') {
                return {
                    domain,
                    uuid: this.graphCoreService.GLOBAL_GEOMETRY_ID,
                };
            }

            const selectedNodeId = this.objectSelectionService.getSelectedNodeId();

            if (selectedNodeId === NONE) {
                return {
                    domain,
                    uuid: null,
                };
            }

            const uuid = this.graphCoreService.getNodeUuidById(selectedNodeId);

            if (!uuid) {
                console.warn('[TapeExecutor] Selected viewport node has no graph UUID', selectedNodeId);

                return {
                    domain,
                    uuid: null,
                };
            }

            return {
                domain,
                uuid,
            };
        }

        const domain = this.graphSessionService.currentDomain();

        return {
            domain,
            uuid: this.resolveObjectUuid(domain),
        };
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

    private resolveObjectUuid(domain: NodeGraphDomain): string | null {
        if (domain === 'Geometry') {
            return this.graphCoreService.GLOBAL_GEOMETRY_ID;
        }
        return this.graphSessionService.currentObjectUuid();
    }

    private resolveDefId(nodeDefId: string): number {
        const n = Number(nodeDefId);
        return Number.isFinite(n) && n > 0 ? n : 0;
    }
}
