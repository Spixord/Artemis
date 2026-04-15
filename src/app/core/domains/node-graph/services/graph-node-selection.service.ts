import { inject, Injectable } from '@angular/core';
import { GraphCoreService } from '@core/domains/node-graph/services/graph-core.service';
import { GraphNode, NodeGraph } from '@core/domains/node-graph/types/node-graph.types';
import { OverlayType, SelectionResult } from '@core/domains/modeling/types/overlay.types';
import { TapeExecutorService } from './tape-executor.service';
import {
  MODELING_DEF,
  ModelingGraphBootstrapService,
} from '@core/domains/modeling/services/modeling-graph-bootstrap.service';
import { WasmLoaderService } from '@services/core/wasm-loader.service';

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

@Injectable({ providedIn: 'root' })
export class GraphNodeSelectionService {
  private readonly graphCoreService = inject(GraphCoreService);
  private readonly tapeExecutorService = inject(TapeExecutorService);
  private readonly modelingGraphBootstrapService = inject(ModelingGraphBootstrapService);
  private readonly wasmLoaderService = inject(WasmLoaderService);

  hasActiveSelectionGroup(): boolean {
    return this.getActiveSelectionGroup(this.graphCoreService.currentGraph) !== null;
  }

  /**
   * Writes the overlay type into the selection group's Element Type input.
   * OverlayControllerService.graphSub reacts to this via graph$ and calls
   * applyOverlayType → setActiveType → setOverlayMode. Same path as the node editor.
   */
  syncElementTypeToGraph(type: OverlayType): void {
    const graph = this.graphCoreService.currentGraph;
    if (graph?.type !== 'Modeling') {
      return;
    }
    const selGroup = this.getActiveSelectionGroup(graph);
    if (!selGroup) {
      return;
    }
    const inp = selGroup.inputs.find((i) => i.name === 'Element Type');
    if (!inp || inp.connected) {
      return;
    }
    this.graphCoreService.updateNodeInputValue(selGroup.nodeId, 'Element Type', OVERLAY_TO_ELEM[type] ?? 2);
  }

  async applyPickResult(
    _wasmHandle: number,
    _result: SelectionResult,
    currentSelection: ReadonlySet<number>,
  ): Promise<boolean> {
    const graph = this.graphCoreService.currentGraph;
    if (graph?.type !== 'Modeling') {
      return false;
    }

    const selGroup = this.getActiveSelectionGroup(graph);
    if (!selGroup) {
      return false;
    }

    const meshInput = selGroup.inputs.find((i) => i.name === 'Mesh');
    if (!meshInput?.connected) {
      return false;
    }

    this.wasmLoaderService.setSelectionIndices(selGroup.nodeId, Uint32Array.from(currentSelection));

    await this.tapeExecutorService.execute('selection');
    return true;
  }

  async clearActiveSelection(): Promise<void> {
    const graph = this.graphCoreService.currentGraph;
    if (graph?.type !== 'Modeling') {
      return;
    }

    const selGroup = this.getActiveSelectionGroup(graph);
    if (!selGroup) {
      return;
    }

    this.wasmLoaderService.clearSelectionIndices(selGroup.nodeId);
    await this.tapeExecutorService.execute('selection');
  }

  private getActiveSelectionGroup(graph: NodeGraph | undefined): GraphNode | null {
    if (!graph || graph.type !== 'Modeling') {
      return null;
    }

    return (
      [...graph.nodes.values()].find(
        (node) =>
          Number(node.nodeDefId) === MODELING_DEF.SELECTION_GROUP &&
          node.inputs.some((i) => i.name === 'Mesh' && i.connected),
      ) ?? null
    );
  }
}
