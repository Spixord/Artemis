import { inject, Injectable } from '@angular/core';
import { GraphCoreService } from '@core/domains/node-graph/services/graph-core.service';
import { WasmLoaderService } from '@services/core/wasm-loader.service';
import { GraphNode, NodeGraph, NONE } from '@core/domains/node-graph/types/node-graph.types';

export const MODELING_DEF = {
  MESH_INPUT: 200001,
  SELECTION_GROUP: 200002,
  MESH_OUTPUT: 200003,
} as const;

@Injectable({ providedIn: 'root' })
export class ModelingGraphBootstrapService {
  private readonly graphCoreService = inject(GraphCoreService);
  private readonly wasmLoaderService = inject(WasmLoaderService);

  async openObjectModelGraph(sourceNodeId: number, objectUuid: string): Promise<boolean> {
    const sourceNode = this.graphCoreService.currentGraph.nodes.get(sourceNodeId);
    if (!sourceNode) {
      return false;
    }

    this.graphCoreService.enterModelingGraph(String(sourceNodeId));
    this.ensureBaseStructure(objectUuid);

    try {
      const handle = this.wasmLoaderService.getMeshForNode(sourceNodeId);
      if (handle !== NONE) {
        this.wasmLoaderService.pinNodeMesh(sourceNodeId, handle);
        this.wasmLoaderService.setSourceMesh(handle);
      }
    } catch {
      /* wasm not ready yet */
    }

    return true;
  }

  private ensureBaseStructure(objectUuid: string): void {
    const graph = this.graphCoreService.currentGraph;

    const meshInput =
      this.findByDef(graph, MODELING_DEF.MESH_INPUT) ??
      this.graphCoreService.createGeometryNode(objectUuid, MODELING_DEF.MESH_INPUT, { x: 80, y: 200 });

    if (!this.findByDef(graph, MODELING_DEF.MESH_OUTPUT)) {
      const meshOutput = this.graphCoreService.createGeometryNode(objectUuid, MODELING_DEF.MESH_OUTPUT, {
        x: 560,
        y: 200,
      });
      this.connectPorts(graph, meshInput, 'Mesh', meshOutput, 'Mesh');
      // Mark as active output — sets the Bool input value so the compiler bakes it
      const activeInput = meshOutput.inputs.find((i) => i.name === 'Active');
      if (activeInput) {
        activeInput.value = true;
      }
    }
  }

  findByDef(graph: NodeGraph, defId: number): GraphNode | undefined {
    return [...graph.nodes.values()].find((n) => Number(n.nodeDefId) === defId);
  }

  connectPorts(graph: NodeGraph, from: GraphNode, fromOutputName: string, to: GraphNode, toInputName: string): void {
    const fromOut = from.outputs.find((o) => o.name === fromOutputName);
    const toIn = to.inputs.find((i) => i.name === toInputName);
    if (!fromOut || !toIn || toIn.connected) {
      return;
    }

    const conn = {
      uuid: this.graphCoreService.generateConnectionUuid(),
      connectionId: this.graphCoreService.generateConnectionId(),
      fromNodeId: from.nodeId,
      fromNodeUuid: from.uuid,
      fromOutputId: fromOut.id,
      toNodeId: to.nodeId,
      toNodeUuid: to.uuid,
      toInputId: toIn.id,
      type: fromOut.type,
    };
    this.graphCoreService.addConnection(conn);
    toIn.connected = true;
    toIn.connectionId = conn.connectionId;
    fromOut.connections.push(String(conn.connectionId));
  }
}
