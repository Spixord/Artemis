import { Injectable } from '@angular/core';
import { IConnectionHandler } from '@core/domains/node-graph/interfaces/connection-handler.interface';
import { GraphNode, NodeInput, NodeOutput } from '@core/domains/node-graph/types/node-graph.types';

@Injectable({
  providedIn: 'root',
})
export class GeometryConnectionHandlerService implements IConnectionHandler {
  onConnect(fromNode: GraphNode, fromOutput: NodeOutput, toNode: GraphNode, toInput: NodeInput): boolean {
    console.log('Connection established:', {
      from: `${fromNode.name}.${fromOutput.name}`,
      to: `${toNode.name}.${toInput.name}`,
      type: fromOutput.type,
    });

    toInput.value = null;

    return true;
  }

  onDisconnect(toNode: GraphNode, toInput: NodeInput): void {
    console.log('Connection removed:', {
      node: toNode.name,
      input: toInput.name,
    });

    const defaultValues: Record<string, any> = {
      Float: 1.0,
      Vec3: [0, 0, 0],
      Mat4: null,
      Mesh: null,
    };

    toInput.value = defaultValues[toInput.type] ?? null;
  }
}
