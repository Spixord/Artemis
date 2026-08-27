import { inject, Injectable } from '@angular/core';
import { ITypeResolver, NodeConnection } from '@core/domains/node-graph/types/node-graph.types';
import { GraphCoreService } from './graph-core.service';
import { IConnectionHandler } from '@core/domains/node-graph/interfaces/connection-handler.interface';
import { GraphSessionService } from '@core/domains/node-graph/services/graph-session.service';

@Injectable()
export class ConnectionCoreService {
    private readonly graphCoreService = inject(GraphCoreService);
    private readonly graphSessionService = inject(GraphSessionService);

    private typeResolver: ITypeResolver | null = null;
    private connectionHandler: IConnectionHandler | null = null;

    setTypeResolver(resolver: ITypeResolver): void {
        this.typeResolver = resolver;
    }

    setConnectionHandler(handler: IConnectionHandler): void {
        this.connectionHandler = handler;
    }

    addConnection(fromNodeId: number, fromOutputId: string, toNodeId: number, toInputId: string): number | null {
        if (!this.canConnect(fromNodeId, fromOutputId, toNodeId, toInputId)) {
            return null;
        }

        const graph = this.graphSessionService.currentGraph;
        const connectionId = this.graphCoreService.generateConnectionId();

        const fromNode = graph.nodes.get(fromNodeId);
        const toNode = graph.nodes.get(toNodeId);

        if (!fromNode || !toNode) {
            return null;
        }

        const fromOutput = fromNode.outputs.find((o) => o.id === fromOutputId);
        const toInput = toNode.inputs.find((i) => i.id === toInputId);

        if (!fromOutput || !toInput) {
            return null;
        }

        // Remove existing connection to the input
        const existingConnection = Array.from(graph.connections.values()).find(
            (conn) => conn.toNodeId === toNodeId && conn.toInputId === toInputId,
        );

        if (existingConnection) {
            this.removeConnection(existingConnection.connectionId);
        }

        // Domain-specific connection logic
        if (this.connectionHandler) {
            const handlerResult = this.connectionHandler.onConnect(fromNode, fromOutput, toNode, toInput);

            if (!handlerResult) {
                return null;
            }
        }

        const connection: NodeConnection = {
            uuid: this.graphCoreService.generateConnectionUuid(),
            connectionId: connectionId,
            fromNodeUuid: fromNode.uuid,
            fromNodeId: fromNode.nodeId,
            toNodeUuid: toNode.uuid,
            toNodeId: toNode.nodeId,
            fromOutputId,
            toInputId,
            type: fromOutput.type,
            fromPortKey: fromOutput.attributes?.portKey ?? fromOutput.name,
            toPortKey: toInput.attributes?.portKey ?? toInput.name,
        };

        // Update node states
        fromOutput.connections.push(toInputId);
        toInput.connected = true;
        toInput.connectionId = connectionId;

        this.graphSessionService.addConnection(connection);

        return connectionId;
    }

    removeConnection(connectionId: number): void {
        const graph = this.graphSessionService.currentGraph;
        const connection = graph.connections.get(connectionId);

        if (!connection) {
            return;
        }

        const fromNodeId = graph.nodes.get(connection.fromNodeId);
        const toNodeId = graph.nodes.get(connection.toNodeId);

        if (fromNodeId && toNodeId) {
            const toInput = toNodeId.inputs.find((i) => i.id === connection.toInputId);
            const fromOutput = fromNodeId.outputs.find((o) => o.id === connection.fromOutputId);

            // Domain-specific disconnection logic
            if (this.connectionHandler && toInput) {
                this.connectionHandler.onDisconnect(toNodeId, toInput);
            }

            if (fromOutput) {
                fromOutput.connections = fromOutput.connections.filter((id) => id !== connection.toInputId);
            }

            if (toInput) {
                toInput.connected = false;
                delete toInput.connectionId;
            }
        }

        this.graphSessionService.removeConnection(connectionId);
    }

    canConnect(fromNodeId: number, fromOutputId: string, toNodeId: number, toInputId: string): boolean {
        // Prevent self-connection
        if (fromNodeId === toNodeId) {
            return false;
        }

        const graph = this.graphSessionService.currentGraph;
        const fromNode = graph.nodes.get(fromNodeId);
        const toNode = graph.nodes.get(toNodeId);

        if (!fromNode || !toNode) {
            return false;
        }

        const fromOutput = fromNode.outputs.find((o) => o.id === fromOutputId);
        const toInput = toNode.inputs.find((i) => i.id === toInputId);

        if (!fromOutput || !toInput) {
            return false;
        }

        // Type compatibility check using injected resolver
        if (this.typeResolver) {
            if (!this.typeResolver.isCompatible(fromOutput.type, toInput.type)) {
                return false;
            }
        } else {
            // Fallback to exact type match
            if (fromOutput.type !== toInput.type) {
                return false;
            }
        }

        // Check for circular dependencies
        return !this.wouldCreateCycle(fromNodeId, toNodeId);
    }

    private wouldCreateCycle(fromNodeId: number, toNodeId: number): boolean {
        const visited = new Set<number>();
        const queue = [toNodeId];
        const graph = this.graphSessionService.currentGraph;

        while (queue.length > 0) {
            const currentNodeId = queue.shift()!;

            if (currentNodeId === fromNodeId) {
                return true;
            }
            if (visited.has(currentNodeId)) {
                continue;
            }

            visited.add(currentNodeId);

            graph.connections.forEach((conn) => {
                if (conn.fromNodeId === currentNodeId) {
                    queue.push(conn.toNodeId);
                }
            });
        }

        return false;
    }
}
