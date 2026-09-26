import { Injectable } from '@angular/core';
import { IConnectionHandler } from '@core/domains/node-graph/interfaces/connection-handler.interface';
import { Node, NodeInput, NodeOutput } from '@core/domains/node-graph/types/node-graph.types';

@Injectable()
export class ModelingConnectionHandlerService implements IConnectionHandler {
    onConnect(fromNode: Node, fromOutput: NodeOutput, toNode: Node, toInput: NodeInput): boolean {
        toInput.value = null;
        return true;
    }

    onDisconnect(toNode: Node, toInput: NodeInput): void {
        const defaults: Record<string, any> = {
            Float: 0.0,
            Int: 0,
            Bool: false,
            Vec3: [0, 0, 0],
            Mesh: null,
            Selection: null,
        };
        toInput.value = defaults[toInput.type] ?? null;
    }
}
