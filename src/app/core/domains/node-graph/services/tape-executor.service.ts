import { inject, Injectable } from '@angular/core';
import { WasmLoaderService } from '@services/core/wasm-loader.service';
import { GraphCoreService } from '@core/domains/node-graph/services/graph-core.service';
import { GraphTopologyService } from '@core/domains/node-graph/services/graph-topology.service';
import { GraphNode, NodeGraph, NodeGraphType, WasmNodeInstance } from '@core/domains/node-graph/types/node-graph.types';

export type ExecTrigger = 'topology' | 'value' | 'selection';

type CompileCache = {
  graphHash: string;
  tapeJson: string;
};

@Injectable({ providedIn: 'root' })
export class TapeExecutorService {
  private readonly wasmLoaderService = inject(WasmLoaderService);
  private readonly graphCoreService = inject(GraphCoreService);
  private readonly graphTopologyService = inject(GraphTopologyService);

  private cache: CompileCache | null = null;

  async execute(trigger: ExecTrigger): Promise<void> {
    if (!this.wasmLoaderService.isInitialized()) {
      return;
    }

    const domain = this.graphCoreService.currentDomain();
    const uuid = this.resolveObjectUuid(domain);
    if (!uuid) {
      return;
    }

    const graph = this.graphCoreService.getGraphForObject(domain, uuid) ?? this.graphCoreService.currentGraph;

    if (!graph || graph.nodes.size === 0) {
      return;
    }

    if (domain !== 'Geometry' && graph.connections.size === 0) {
      return;
    }

    const { sorted, hasCycle } = this.graphTopologyService.topoSort(graph);
    if (hasCycle) {
      console.error('[TapeExecutor] Cycle detected — refusing to compile');
      return;
    }

    const reachable = this.graphTopologyService.treeShake(graph);
    const active = sorted.filter((n) => reachable.has(n.id));

    if (domain !== 'Geometry' && !this.activeSetHasConnections(graph, active)) {
      return;
    }

    const currentHash = this.graphTopologyService.graphHash(graph);
    const needsRecompile = trigger === 'topology' || this.cache === null || this.cache.graphHash !== currentHash;

    if (needsRecompile) {
      if (!this.compile(graph, active, domain)) {
        return;
      }
    }

    this.run();
  }

  invalidate(): void {
    this.cache = null;
  }

  private compile(graph: NodeGraph, active: GraphNode[], domain: NodeGraphType): boolean {
    const graphJson = this.serialize(active, graph);
    let tapeJson: string;
    try {
      tapeJson = this.wasmLoaderService.getModule().compile_graph(graphJson);
    } catch (e) {
      console.error('[TapeExecutor] compile_graph failed', e);
      return false;
    }
    this.cache = { graphHash: this.graphTopologyService.graphHash(graph), tapeJson };
    return true;
  }

  private run(): void {
    if (!this.cache) {
      return;
    }
    try {
      this.wasmLoaderService.getModule().run_tape(this.cache.tapeJson);
    } catch (e) {
      console.error('[TapeExecutor] run_tape failed', e);
    }
  }

  private activeSetHasConnections(graph: NodeGraph, active: GraphNode[]): boolean {
    const activeIds = new Set(active.map((n) => n.id));
    for (const conn of graph.connections.values()) {
      if (activeIds.has(conn.fromNodeId) && activeIds.has(conn.toNodeId)) {
        return true;
      }
    }
    return false;
  }

  private serialize(active: GraphNode[], graph: NodeGraph): string {
    const nodeIdToNum = new Map<string, number>();
    active.forEach((n, i) => nodeIdToNum.set(n.id, i + 1));

    const wasmNodes: WasmNodeInstance[] = [];

    for (const node of active) {
      const numId = nodeIdToNum.get(node.id)!;
      const defNumeric = this.resolveDefId(node.nodeDefId);
      const inputs: any[] = [];

      for (const inp of node.inputs) {
        if (inp.connected) {
          continue;
        }
        if (inp.value === null || inp.value === undefined) {
          continue;
        }
        inputs.push({ port: node.inputs.indexOf(inp), value: inp.value });
      }

      wasmNodes.push({ id: numId, def_id: defNumeric, inputs });
    }

    const wasmConns: any[] = [];
    for (const conn of graph.connections.values()) {
      const fromNum = nodeIdToNum.get(conn.fromNodeId);
      const toNum = nodeIdToNum.get(conn.toNodeId);
      if (!fromNum || !toNum) {
        continue;
      }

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

      wasmConns.push({ from_node: fromNum, from_port: fromPort, to_node: toNum, to_port: toPort });
    }

    return JSON.stringify({ nodes: wasmNodes, connections: wasmConns });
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
