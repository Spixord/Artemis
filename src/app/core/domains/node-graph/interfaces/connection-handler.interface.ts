import {
  GraphNode,
  NodeInput,
  NodeOutput,
} from '@core/domains/node-graph/types/node-graph.types';

/**
 * Interface for domain-specific connection behavior
 */
export interface IConnectionHandler {
  /**
   * Called when establishing a connection
   * @returns true if connection was successfully established, false otherwise
   */
  onConnect(
    fromNode: GraphNode,
    fromOutput: NodeOutput,
    toNode: GraphNode,
    toInput: NodeInput,
  ): boolean;

  /**
   * Called when removing a connection
   */
  onDisconnect(toNode: GraphNode, toInput: NodeInput): void;
}
