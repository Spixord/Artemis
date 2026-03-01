import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import {
  GraphNode,
  NodeGraph,
  NodeInput,
  NodeOutput,
  NodePosition,
  WasmConnection,
  WasmNodeInputValue,
  WasmNodeInstance,
  WasmSchema,
} from '@core/domains/node-graph/types/node-graph.types';
import { GraphCoreService } from '@core/domains/node-graph/services/graph-core.service';
import { WasmLoaderService } from '../../modeling/services/wasm-loader.service';
import { DomainRegistryService } from '@core/domains/node-graph/services/domain-registry.service';

@Injectable({
  providedIn: 'root',
})
export class GraphModelService {
  private readonly graphCoreService = inject(GraphCoreService);
  private readonly domainRegistryService = inject(DomainRegistryService);
  private readonly wasmLoaderService = inject(WasmLoaderService);

  get graph$(): Observable<NodeGraph> {
    return this.graphCoreService.graph$;
  }

  get currentGraph(): NodeGraph {
    return this.graphCoreService.currentGraph;
  }

  get currentObjectUuid(): string | null {
    return this.graphCoreService.currentObjectUuid;
  }

  private schema: WasmSchema | null = null;
  private schemaIndexByNumericId = new Map<number, any>();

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
    if (!this.schema?.domains) {
      return;
    }
    for (const d of this.schema.domains) {
      for (const c of d.categories || []) {
        for (const n of c.nodes || []) {
          this.schemaIndexByNumericId.set(n.id, n);
        }
      }
    }
  }

  getGeometryCategories(): { category: { id: number; name: string }; nodes: any[] }[] {
    this.ensureSchemaLoaded();
    const domain = this.schema?.domains?.find((d) => d.domain.name === 'Geometry');
    return domain?.categories ?? [];
  }

  createNodeFromSchemaNumericId(objectUuid: string, wasmNodeId: number, position: NodePosition): GraphNode {
    this.ensureSchemaLoaded();
    const def = this.schemaIndexByNumericId.get(wasmNodeId);
    if (!def) {
      throw new Error('Schema node id not found: ' + wasmNodeId);
    }

    console.log(def);

    const id = this.graphCoreService.generateNodeId();
    const label = def.metadata?.label ?? `node_${wasmNodeId}`;
    const categories = this.getGeometryCategories();

    const inputs: NodeInput[] = (def.signature?.inputs || []).map((i: any) => ({
      id: `${id}_in_${i.name}`,
      name: i.name,
      type: i.data_type ?? 'Any',
      value: this.graphCoreService.extractDefaultFromPort(i),
      connected: false,
      attributes: {},
    }));

    const outputs: NodeOutput[] = (def.signature?.outputs || []).map((o: any) => ({
      id: `${id}_out_${o.name}`,
      name: o.name,
      type: o.data_type ?? 'Any',
      connections: [],
      attributes: {},
    }));

    const node: GraphNode = {
      id,
      name: label,
      category: categories[def.metadata.category]?.category?.name,
      nodeDefId: String(wasmNodeId),
      position,
      inputs,
      outputs,
      collapsed: false,
    };

    this.graphCoreService.addNode(node);
    return node;
  }

  serializeGraphForWasm(graph: NodeGraph): string {
    this.ensureSchemaLoaded();
    const nodeIdToNum = new Map<string, number>();
    let next = 1;
    for (const key of graph.nodes.keys()) {
      nodeIdToNum.set(key, next++);
    }

    const wasmNodes: WasmNodeInstance[] = [];

    for (const [nodeId, node] of graph.nodes.entries()) {
      const defNumeric = this.resolveDefNumeric(node.nodeDefId);
      const numericId = nodeIdToNum.get(nodeId)!;

      const inputValues: WasmNodeInputValue[] = [];

      const def = this.schemaIndexByNumericId.get(defNumeric);

      node.inputs.forEach((inp, index) => {
        // prefer explicit UI value if provided (not null/undefined) otherwise fallback to schema default
        let value = inp.value;
        if (value === null || value === undefined) {
          if (def && def.signature && def.signature.inputs && def.signature.inputs[index]) {
            value = this.graphCoreService.extractDefaultFromPort(def.signature.inputs[index]);
          }
        }
        if (value !== null && value !== undefined) {
          inputValues.push({
            port: index,
            value,
          });
        }
      });

      wasmNodes.push({
        id: numericId,
        def_id: defNumeric,
        inputs: inputValues,
      });
    }

    const wasmConns: WasmConnection[] = [];
    for (const conn of graph.connections.values()) {
      const fromNum = nodeIdToNum.get(conn.fromNodeId);
      const toNum = nodeIdToNum.get(conn.toNodeId);
      if (!fromNum || !toNum) {
        continue;
      }
      const fromPort = this.findOutputIndex(graph, conn.fromNodeId, conn.fromOutputId);
      const toPort = this.findInputIndex(graph, conn.toNodeId, conn.toInputId);
      wasmConns.push({ from_node: fromNum, from_port: fromPort, to_node: toNum, to_port: toPort });
    }

    return JSON.stringify({ nodes: wasmNodes, connections: wasmConns });
  }

  private resolveDefNumeric(nodeDefId: string): number {
    // nodeDefId may already be numeric string
    const maybeNum = Number(nodeDefId);
    if (Number.isFinite(maybeNum) && maybeNum > 0) {
      return maybeNum;
    }
    const reg = this.domainRegistryService.resolveNumericId(nodeDefId);
    if (reg && reg > 0) {
      return reg;
    }
    for (const [num, meta] of this.schemaIndexByNumericId.entries()) {
      const label = meta.metadata?.label ?? '';
      if (label === nodeDefId || String(num) === nodeDefId) {
        return num;
      }
    }
    return 0;
  }

  private findInputIndex(graph: NodeGraph, nodeId: string, inputId: string): number {
    const node = graph.nodes.get(nodeId);
    if (!node) {
      return 0;
    }
    const idx = node.inputs.findIndex((i) => i.id === inputId || i.name === inputId);
    return idx >= 0 ? idx : 0;
  }

  private findOutputIndex(graph: NodeGraph, nodeId: string, outputId: string): number {
    const node = graph.nodes.get(nodeId);
    if (!node) {
      return 0;
    }
    const idx = node.outputs.findIndex((o) => o.id === outputId || o.name === outputId);
    return idx >= 0 ? idx : 0;
  }
}

function getDefaultForType(type: string): any {
  switch (type) {
    case 'Float':
    case 'Number':
      return 0.0;
    case 'Int':
      return 0;
    case 'Vector2':
      return { x: 0, y: 0 };
    case 'Vector3':
      return { x: 0, y: 0, z: 0 };
    case 'Boolean':
      return false;
    case 'String':
      return '';
    default:
      return null;
  }
}
