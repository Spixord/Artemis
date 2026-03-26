import { inject, Injectable } from '@angular/core';
import { GraphCoreService } from '@core/domains/node-graph/services/graph-core.service';
import { GraphNode } from '@core/domains/node-graph/types/node-graph.types';
import { OverlayType } from '@core/domains/modeling/types/overlay.types';
import { SelectionResult } from '@core/domains/modeling/types/overlay.types';
import { TapeExecutorService } from './tape-executor.service';

@Injectable({ providedIn: 'root' })
export class GraphNodeSelectionService {
  private readonly graphCoreService = inject(GraphCoreService);
  private readonly tapeExecutorService = inject(TapeExecutorService);

  /** Called after every successful pick in edit mode. */
  async applyPickResult(
    _wasmHandle: number,
    result: SelectionResult,
    currentSelection: ReadonlySet<number>,
  ): Promise<void> {
    if (this.graphCoreService.currentGraph?.type !== 'Modeling') {
      return;
    }

    let dirty = false;

    for (const node of this.graphCoreService.currentGraph.nodes.values()) {
      if (!node.nodeDefId?.startsWith('__selection__')) {
        continue;
      }

      const idxInput = node.inputs.find((i) => i.name === 'Indices');
      if (idxInput) {
        idxInput.value = [...currentSelection];
        dirty = true;
      }

      const typeInput = node.inputs.find((i) => i.name === 'Overlay Type');
      if (typeInput) {
        typeInput.value = result.type;
      }
    }

    if (dirty) {
      await this.tapeExecutorService.execute('selection');
    }
  }

  async onOverlayTypeChanged(newType: OverlayType): Promise<void> {
    if (this.graphCoreService.currentGraph?.type !== 'Modeling') {
      return;
    }

    let dirty = false;
    for (const node of this.graphCoreService.currentGraph.nodes.values()) {
      if (!node.nodeDefId?.startsWith('__selection__')) {
        continue;
      }
      const typeInput = node.inputs.find((i) => i.name === 'Overlay Type');
      if (typeInput && typeInput.value !== newType) {
        typeInput.value = newType;
        const idxInput = node.inputs.find((i) => i.name === 'Indices');
        if (idxInput) {
          idxInput.value = [];
        }
        dirty = true;
      }
    }

    if (dirty) {
      await this.tapeExecutorService.execute('value');
    }
  }

  private findInputNode(): GraphNode | undefined {
    for (const n of this.graphCoreService.currentGraph.nodes.values()) {
      if (n.nodeDefId?.startsWith('__input__')) {
        return n;
      }
    }
    return undefined;
  }
}
