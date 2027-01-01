import type { NodeInput, NodeOutput } from '@core/domains/node-graph/types/node-graph.types';

export const MX_TASK = {
    INIT: 'MATERIALX_INIT',
    SETUP_LIGHTS: 'MATERIALX_SETUP_LIGHTS',
    GENERATE: 'MATERIALX_GENERATE',
    ASSIGN: 'MATERIALX_ASSIGN',
    GRAPH_OP: 'MATERIALX_GRAPH_OP',
    EXPORT: 'MATERIALX_EXPORT',
    IMPORT: 'MATERIALX_IMPORT',
    BIND_IDS: 'MATERIALX_BIND_IDS',
} as const;

export const MX_TYPE_DEFAULTS: Record<string, any> = {
    integer: 0,
    float: 0.0,
    boolean: false,
    vector2: [0, 0],
    vector3: [0, 0, 0],
    vector4: [0, 0, 0, 0],
    color3: [0, 0, 0],
    color4: [0, 0, 0, 0],
    matrix33: [1, 0, 0, 0, 1, 0, 0, 0, 1],
    matrix44: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    filename: '',
    string: '',
};

export type MxLightParams = { direction: number[]; color: number[]; intensity: number };
export type MxLightDataDto = { type: number; direction: number[]; color: number[]; intensity: number };

export type MxCtx = { parentNodeId: number | null; inSubgraph: boolean };
export type MxNodeMeta = {
    name: string;
    type: string;
    category: string;
    kind: 'node' | 'nodegraph' | 'input' | 'output';
};

export type MxNodeDescriptor = {
    name: string; // UI name
    mxName: string; // MaterialX element name
    type: string;
    category: string;
    kind: MxNodeMeta['kind'];
    nodeDefId: string;
    inputs: NodeInput[];
    outputs: NodeOutput[];
};

export type MxInterfaceDto = {
    inputs: { name: string; type: string; value: unknown; attributes: Record<string, any> }[];
    outputs: { name: string; type: string; attributes: Record<string, any> }[];
};

export type MxAssignOp =
    | { op: 'set'; assignName: string; geomName: string; materialName: string; lookName: string }
    | { op: 'remove'; assignName: string; lookName: string };

export type MxGraphOp =
    | { op: 'addNode'; nodeId: number; nodeDefId: string; nodeName: string; category: string; type: string; ctx: MxCtx }
    | { op: 'addCustomNodeGraph'; nodeId: number; nodeGraphName: string }
    | { op: 'removeNode'; nodeId: number }
    | {
          op: 'setValue';
          nodeId: number;
          inputName: string;
          type: string;
          value: unknown;
          ctx: { parentNodeId: number | null; nodeName: string };
      }
    | {
          op: 'connect';
          kind: 'interface' | 'output' | 'nodegraph' | 'node';
          fromNodeId: number;
          fromNodeName: string;
          fromOutputName: string;
          toNodeId: number;
          toInputName: string;
      }
    | { op: 'disconnect'; toNodeId: number; toInputName: string; restoreValue: unknown; type: string }
    | { op: 'readInterfaces'; nodeId: number }
    | { op: 'readSubgraph'; nodeId: number }
    | { op: 'clearElements' };

export type MxGraphOpResult = { results: unknown[]; errors: (string | null)[] };

export type MxExportRequest = {
    exportAll: boolean;
    scope: { kind: 'subgraph'; parentNodeId: number } | { kind: 'graph'; nodeIds: number[]; currentObjectUuid: string };
};

export type MxImportDescriptor = MxNodeDescriptor & { importName: string };
export type MxImportResult = {
    descriptors: MxImportDescriptor[];
    connections: { fromName: string; outputName: string; toName: string; inputName: string }[];
    firstMaterialName: string | null;
};

export type MxNodeDefDto = { id: string; type: string; category: string; description: string };
export type MxInitResult = { nodeDefs: MxNodeDefDto[] };

export type MxGenerateRequest = {
    target:
        | { kind: 'assign'; assignName: string; groupName: string; ensureDefault?: boolean }
        | { kind: 'node'; name: string };
    lookName: string;
    cachedMaterials: string[]; // names the main thread already has a NodeMaterial for
};

export type MxShaderPayload = {
    materialName: string;
    isTransparent: boolean;
    wgsl: string;
    manifest: unknown;
    textures: { key: string; file: string }[];
    uniformPaths: [string, string][]; // [path, variableName]
};

export type MxGenerateResult =
    | ({ status: 'ok' } & MxShaderPayload)
    | { status: 'cached'; materialName: string }
    | { status: 'skipped'; reason: 'invalid-doc' | 'no-element' | 'dot-unconnected' | 'mix'; message?: string };
