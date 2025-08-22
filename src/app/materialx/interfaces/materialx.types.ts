export interface MaterialXNode extends MaterialXOutput {
  id: string;
  category: string;
  inputs: Record<string, MaterialXInput>;
  outputs: Record<string, MaterialXOutput>;
  position?: { x: number; y: number };
}

export interface MaterialXInput extends MaterialXOutput {
  value?: any;
  connected?: boolean;
  connectionId?: string;
}

export interface MaterialXOutput {
  name: string;
  type: string;
}

export interface MaterialXConnection {
  id: string;
  sourceNodeId: string;
  sourceOutput: string;
  targetNodeId: string;
  targetInput: string;
}

export interface MaterialXGraph {
  id: string;
  name: string;
  nodes: MaterialXNode[];
  connections: MaterialXConnection[];
  metadata?: Record<string, any>;
}

export interface MaterialXDocument {
  version: string;
  graphs: MaterialXGraph[];
  nodeDefinitions: Record<string, MaterialXNodeDefinition>;
}

export interface MaterialXNodeDefinition {
  type: string;
  category: string;
  inputs: Record<string, { type: string; defaultValue?: any }>;
  outputs: Record<string, { type: string }>;
}
