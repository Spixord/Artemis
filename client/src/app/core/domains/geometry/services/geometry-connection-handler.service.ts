import { Injectable } from '@angular/core';
import { IConnectionHandler } from '@core/domains/node-graph/interfaces/connection-handler.interface';
import { Node, NodeInput, NodeOutput } from '@core/domains/node-graph/types/node-graph.types';

@Injectable({
    providedIn: 'root',
})
export class GeometryConnectionHandlerService implements IConnectionHandler {
    onConnect(fromNode: Node, fromOutput: NodeOutput, toNode: Node, toInput: NodeInput): boolean {
        toInput.value = null;

        return true;
    }

    onDisconnect(toNode: Node, toInput: NodeInput): void {
        const defaultValues: Record<string, any> = {
            Float: 1.0,
            Vec3: [0, 0, 0],
            Mat4: null,
            Mesh: null,
        };

        toInput.value = defaultValues[toInput.type] ?? null;
    }
}
