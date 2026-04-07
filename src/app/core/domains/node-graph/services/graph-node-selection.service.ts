import {inject, Injectable} from '@angular/core';
import {GraphCoreService} from '@core/domains/node-graph/services/graph-core.service';
import {GraphNode, NodeGraph} from '@core/domains/node-graph/types/node-graph.types';
import {OverlayType, SelectionResult} from '@core/domains/modeling/types/overlay.types';
import {TapeExecutorService} from './tape-executor.service';
import {WasmLoaderService} from '@services/core/wasm-loader.service';
import {
  MODELING_DEF,
  ModelingGraphBootstrapService,
} from '@core/domains/modeling/services/modeling-graph-bootstrap.service';

export const OVERLAY_TO_ELEM: Record<OverlayType, number> = {
  [OverlayType.VERTEX]: 0,
  [OverlayType.EDGE]: 1,
  [OverlayType.FACE]: 2,
};

export const ELEM_TO_OVERLAY: Record<number, OverlayType> = {
  0: OverlayType.VERTEX,
  1: OverlayType.EDGE,
  2: OverlayType.FACE,
};

@Injectable({providedIn: 'root'})
export class GraphNodeSelectionService {
  private readonly graphCoreService = inject(GraphCoreService);
  private readonly tapeExecutorService = inject(TapeExecutorService);
  private readonly wasmLoaderService = inject(WasmLoaderService);
  private readonly modelingGraphBootstrapService = inject(ModelingGraphBootstrapService);

  async applyPickResult(
    _wasmHandle: number,
    result: SelectionResult,
    currentSelection: ReadonlySet<number>,
  ): Promise<boolean> {
    if (this.graphCoreService.currentGraph?.type !== 'Modeling') {
      return false;
    }

    const graph = this.graphCoreService.currentGraph;
    this.ensureSelectionGroup(graph);

    const selGroup = this.modelingGraphBootstrapService.findByDef(graph, MODELING_DEF.SELECTION_GROUP);
    const nodeElemType = this.getNodeElemType(selGroup);

    const indices = new Uint32Array([...currentSelection]);
    this.wasmLoaderService.setPendingSelection(indices, nodeElemType);

    await this.tapeExecutorService.execute('selection');

    return true;
  }

  async onOverlayTypeChanged(newType: OverlayType): Promise<void> {
    if (this.graphCoreService.currentGraph?.type !== 'Modeling') return;

    const elemType = OVERLAY_TO_ELEM[newType] ?? 2;

    this.wasmLoaderService.setPendingSelection(new Uint32Array(), elemType);

    for (const node of this.graphCoreService.currentGraph.nodes.values()) {
      if (Number(node.nodeDefId) !== MODELING_DEF.SELECTION_GROUP) continue;
      if (!node.inputs.find(i => i.name === 'Element Type')?.connected) {
        this.graphCoreService.updateNodeInputValue(node.nodeId, 'Element Type', elemType);
      }
    }

    await this.tapeExecutorService.execute('selection');
  }

  private getNodeElemType(selGroup: GraphNode | undefined): number {
    if (!selGroup) return 2;
    const inp = selGroup.inputs.find(i => i.name === 'Element Type');
    if (!inp || inp.connected) return 2;
    return typeof inp.value === 'number' ? inp.value : 2;
  }

  private ensureSelectionGroup(graph: NodeGraph): void {
    const meshInput = this.modelingGraphBootstrapService.findByDef(graph, MODELING_DEF.MESH_INPUT);
    if (!meshInput) return;

    if (!this.modelingGraphBootstrapService.findByDef(graph, MODELING_DEF.SELECTION_GROUP)) {
      const uuid = this.graphCoreService.currentObjectUuid!;
      const pos = {
        x: meshInput.position.x + 220,
        y: meshInput.position.y + 140,
      };
      const selGroup = this.graphCoreService.createGeometryNode(
        uuid,
        MODELING_DEF.SELECTION_GROUP,
        pos,
      );

      this.modelingGraphBootstrapService.connectPorts(graph, meshInput, 'Mesh', selGroup, 'Mesh');
    }
  }
}
