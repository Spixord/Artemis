import { Node, NodeInput, NodeOutput } from '@core/domains/node-graph/types/node-graph.types';

/**
 * Interface for domain-specific connection behavior
 */
export type IConnectionHandler = {
    /**
     * Called when establishing a connection
     * @returns true if connection was successfully established, false otherwise
     */
    onConnect(fromNode: Node, fromOutput: NodeOutput, toNode: Node, toInput: NodeInput): boolean;

    /**
     * Called when removing a connection
     */
    onDisconnect(toNode: Node, toInput: NodeInput): void;
};
