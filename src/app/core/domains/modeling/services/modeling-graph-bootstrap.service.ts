import { inject, Injectable } from '@angular/core';
import { GraphCoreService } from '@core/domains/node-graph/services/graph-core.service';
import { ObjectSelectionService } from '@services/selection/object-selection.service';
import { GraphNode } from '@core/domains/node-graph/types/node-graph.types';

const VIRTUAL_INPUT_DEF_ID = '__input__';

@Injectable({ providedIn: 'root' })
export class ModelingGraphBootstrapService {
  private readonly graphCoreService = inject(GraphCoreService);
  private readonly objectSelectionService = inject(ObjectSelectionService);

  ensureInputNode(wasmHandle?: number): void {
    const handle = wasmHandle ?? this.objectSelectionService.getSelectedWasmMesh();
    if (handle === undefined || handle === null) {
      return;
    }

    const graph = this.graphCoreService.currentGraph;
    const existing = [...graph.nodes.values()].find((n) => n.nodeDefId === VIRTUAL_INPUT_DEF_ID);

    if (existing) {
      existing.attributes = { ...(existing.attributes ?? {}), wasmHandle: handle };
      const input = existing.inputs.find((i) => i.name === 'Mesh');
      if (input) {
        input.value = handle;
      }
      this.graphCoreService.addNode(existing); // or emit graph update if you prefer
      return;
    }

    const nodeId = this.graphCoreService.generateNodeId();

    const node: GraphNode = {
      id: nodeId,
      name: 'Input',
      category: 'Input',
      nodeDefId: VIRTUAL_INPUT_DEF_ID,
      position: { x: 120, y: 120 },
      inputs: [
        {
          id: `${nodeId}_in_mesh`,
          name: 'Mesh',
          type: 'Mesh',
          value: handle,
          connected: false,
          attributes: {},
        },
      ],
      outputs: [
        {
          id: `${nodeId}_out_mesh`,
          name: 'Mesh',
          type: 'Mesh',
          connections: [],
          attributes: {},
        },
      ],
      attributes: { wasmHandle: handle },
    };

    this.graphCoreService.addNode(node);
  }
}
