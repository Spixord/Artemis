import { IConnectionHandler } from '@core/domains/node-graph/interfaces/connection-handler.interface';

export type NodeGraphType = 'Geometry' | 'Material' | 'Modeling';

export interface NodePosition {
  x: number;
  y: number;
}

export interface NodeInput {
  id: string;
  name: string;
  type: string;
  value?: any;
  connected: boolean;
  connectionId?: string;
  attributes?: Record<string, any>;
}

export interface NodeOutput {
  id: string;
  name: string;
  type: string;
  connections: string[];
  attributes?: Record<string, any>;
}

export interface NodeConnection {
  id: string;
  fromNodeId: string;
  fromOutputId: string;
  toNodeId: string;
  toInputId: string;
  type: string;
}

export interface GraphNode {
  id: string;
  name: string;
  category: string;
  nodeDefId: string;
  position: NodePosition;
  inputs: NodeInput[];
  outputs: NodeOutput[];
  collapsed?: boolean;
}

export interface SubgraphData {
  nodes: GraphNode[];
  connections: NodeConnection[];
}

export interface NodeGraph {
  id: string;
  name: string;
  type: NodeGraphType;
  nodes: Map<string, GraphNode>;
  connections: Map<string, NodeConnection>;
  selectedNodes: Set<string>;
  selectedConnections: Set<string>;
}

export interface NodeDefinition {
  id: string;
  name: string;
  category: string;
  type: string;
  description: string;
}

export interface NodeDropData {
  id: string;
  name: string;
  category: string;
  type: string;
  nodeDefId: string;
}

/**
 * Interface for type compatibility resolution
 * Each domain implements this
 */
export abstract class ITypeResolver {
  abstract isCompatible(fromType: string, toType: string): boolean;
  abstract getGraphType(): NodeGraphType;
}

export interface INodeRenderer {
  /**Renders custom node header - Material only returns null for default*/
  renderNodeHeader?(node: GraphNode): any;
  renderNodeBody?(node: GraphNode): any;
  /**CSS classes applied to node wrapper*/
  getNodeCSSClasses?(node: GraphNode): string;
  /**Custom header buttons/controls*/
  getHeaderActions?(node: GraphNode): HeaderAction[];
  /**Get domain-specific node component - returns component class or null*/
  getNodeComponent?(category: string): any;
}

export interface HeaderAction {
  id: string;
  icon?: string;
  label: string;
  title: string;
  disabled?: boolean;
  handler: (nodeId: string) => void;
}

export interface IInputControlRenderer {
  /**Can this renderer handle this input type?*/
  canHandle(inputType: string): boolean;
  /**Return component type or null for default*/
  getComponent(): any;
  /**Helper to get default value for this type*/
  getDefaultValue(input: NodeInput): any;
}

export interface IDomainConfig {
  typeResolver: ITypeResolver;
  connectionHandler: IConnectionHandler;
  nodeRenderer?: INodeRenderer;
  inputControlRenderers?: Map<string, IInputControlRenderer>;
  socketColorMap?: Map<string, string>;
  allowSubgraphs?: boolean;
}

export interface ConnectionStartInfo {
  nodeId: string;
  socketId: string;
  socketType: string;
  type: 'input' | 'output';
}

export interface ConnectionPreviewInfo {
  path: string;
  color: string;
}

export interface InteractionState {
  isConnecting: boolean;
  isPanning: boolean;
  connectionStart: ConnectionStartInfo | null;
  connectionPreview: ConnectionPreviewInfo | null;
  selectedConnectionId: string | null;
}

export interface CategoryState {
  name: string;
  expanded: boolean;
  nodes: NodeDefinition[];
}

export interface ViewportState {
  zoom: number;
  panX: number;
  panY: number;
}

export interface SocketEvent {
  nodeId: string;
  socketId: string;
  socketType: string;
  type: 'input' | 'output' | 'disconnect';
  event: MouseEvent;
  socketPos?: { x: number; y: number };
  connectionId?: string;
}

export interface InputValueChangeEvent {
  nodeId: string;
  inputName: string;
  value: any;
  inputType: string;
}
