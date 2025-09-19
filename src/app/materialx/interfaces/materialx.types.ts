import * as THREE from 'three';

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

export interface NodeConnection {
  id: string;
  fromNodeId: string;
  fromOutputId: string;
  toNodeId: string;
  toInputId: string;
  type: string;
}

export interface NodeGraph {
  id: string;
  name: string;
  nodes: Map<string, GraphNode>;
  connections: Map<string, NodeConnection>;
  selectedNodes: Set<string>;
  selectedConnections: Set<string>;
}

export interface NodeDefinition {
  id: string;
  name: string;
  category: string;
  description: string;
}

export interface InteractionState {
  isDragging: boolean;
  isConnecting: boolean;
  isPanning: boolean;
  dragStartX: number;
  dragStartY: number;
  connectionStart: {
    nodeId: string;
    socketId: string;
    socketType: string;
    type: 'input' | 'output';
  } | null;
  hoveredNode: string | null;
  draggedNodes: Set<string>;
  connectionPreview?: {
    startX: number;
    startY: number;
    endX: number;
    endY: number;
    type: string;
  };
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

export interface Command {
  execute(obj?: THREE.Mesh): void;
  undo(obj?: THREE.Mesh): void;
  description: string;
}
