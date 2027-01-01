import { IConnectionHandler } from '@core/domains/node-graph/interfaces/connection-handler.interface';

// eslint-disable-next-line no-bitwise
export const NONE = 0xffffffff >>> 0;

export type WasmNodeDef = {
    id: number;
    metadata: WasmNodeMetadata;
    signature: WasmNodeSignature;
    lowering: WasmOpTemplate[];
};

export type WasmNodeMetadata = {
    label: string;
    description: string;
    category: number;
};

export type WasmNodeSignature = {
    inputs: WasmInputPort[];
    outputs: WasmOutputPort[];
};

export type WasmOpTemplate = {
    op: WasmOpCode;
    inputs: number[];
    outputs: number[];
};

export enum WasmOpCode {
    GenerateCube = 0,
    SelectElements = 1,
    CopyMeshHandle = 2,
}

export type WasmInputPort = {
    name: string;
    data_type: WasmDataType;
    default?: WasmDefaultValue;
    widget?: InputWidget | null;
    options?: SelectOption[] | null;
    attributes?: PortAttributes | null;
};

export type WasmOutputPort = {
    name: string;
    data_type: WasmDataType;
};

export enum WasmDataType {
    Bool = 'Bool',
    Int = 'Int',
    Float = 'Float',
    Vec3 = 'Vec3',
    Mesh = 'Mesh',
    Selection = 'Selection',
    String = 'String',
    File = 'File',
}

export type WasmDefaultValue =
    | { kind: 'Bool'; value: boolean }
    | { kind: 'Int'; value: number }
    | { kind: 'Float'; value: number }
    | { kind: 'Vec3'; value: [number, number, number] };

export type WasmSchema = {
    domains: DomainSchema[];
};

export type WasmNodeInstance = {
    id: number;
    def_id: number;
    metadata?: Record<string, any> | null;
    scope?: number | null;
    inputs: WasmNodeInputValue[];
};

export type WasmGraphScope = {
    id: number;
    name: string;
    parent: number | null;
};

export type WasmNodeInputValue = {
    port: number;
    value: unknown;
};

export type WasmConnection = {
    from_node: number;
    from_port: number;
    to_node: number;
    to_port: number;
};

export type NodeGraphInterfaceInput = {
    /**
     * Stable key of the input exposed by the parent subgraph node.
     */
    key: string;

    /**
     * Internal input that receives the value from the parent.
     */
    target: {
        nodeUuid: string;
        portKey: string;
    };
};

export type NodeGraphInterfaceOutput = {
    /**
     * Stable key of the output exposed by the parent subgraph node.
     */
    key: string;

    /**
     * Internal output that supplies the value to the parent.
     */
    source: {
        nodeUuid: string;
        portKey: string;
    };
};

export type NodeGraphInterface = {
    inputs: NodeGraphInterfaceInput[];
    outputs: NodeGraphInterfaceOutput[];
};

export type DomainDef = {
    id: number;
    name: string;
    description: string;
};

export type CategoryDef = {
    id: number;
    domain: number;
    parents: number[];
    name: string;
    description: string;
};

export type DomainSchema = {
    domain: DomainDef;
    categories: CategorySchema[];
};

export type CategorySchema = {
    category: CategoryDef;
    nodes: WasmNodeDef[];
};

export type NodeGraphDomain = string;

export type InputWidget = 'text' | 'select';

export type NodeKind = 'collection' | 'object' | 'mesh' | 'material';

export type PortAttributes = Record<string, any> & {
    portKey?: string;
};

export type SelectOption = {
    value: number;
    label: string;
};

export type NodePosition = {
    x: number;
    y: number;
};

export type NodeInput = {
    id: string;
    name: string;
    type: string;
    value?: any;
    connected: boolean;
    connectionId?: number;
    attributes?: PortAttributes;
    widget?: InputWidget;
    options?: SelectOption[];
};

export type NodeOutput = {
    id: string;
    name: string;
    type: string;
    connections: string[];
    attributes?: PortAttributes;
};

export type NodeConnection = {
    uuid: string;
    connectionId: number;

    fromNodeUuid: string;
    fromNodeId: number;

    toNodeUuid: string;
    toNodeId: number;

    fromOutputId: string;
    toInputId: string;

    fromPortKey?: string;
    toPortKey?: string;

    type: string;
};

export type DataRef = {
    blobId: string;
    size: number;
    contentType: string;
    metadata?: Record<string, string | number | boolean>;
};

export type Node = {
    uuid: string;
    nodeId: number;
    nodeDefId: string;
    name: string;
    category: string;
    position: NodePosition;
    inputs: NodeInput[];
    outputs: NodeOutput[];
    kind: NodeKind;
    subgraphId?: string | null;
    collapsed?: boolean;
    dataRefs?: Record<string, DataRef>;
    attributes?: Record<string, any>;
};

export type SubgraphData = {
    nodes: Node[];
    connections: NodeConnection[];
};

export type NodeGraph = {
    id: string;
    name: string;
    type: NodeGraphDomain;
    nodes: Map<number, Node>;
    connections: Map<number, NodeConnection>;
    selectedNodes: Set<number>;
    selectedConnections: Set<number>;
    displayNodeId: number | null;
    parentGraphId?: string | null;
    ownerNodeUuid?: string | null;
    interface: NodeGraphInterface;
};

export type NodeDefinition = {
    id: string;
    numericId?: number;
    name: string;
    category: string;
    type: string;
    description: string;
};

export type NodeDropData = {
    id: string;
    name: string;
    category: string;
    type: string;
    nodeDefId: string;
};

export abstract class ITypeResolver {
    abstract isCompatible(fromType: string, toType: string): boolean;

    abstract getGraphType(): NodeGraphDomain;
}

export type INodeRenderer = {
    /**Renders custom node header - Material only returns null for default*/
    renderNodeHeader?(node: Node): any;
    renderNodeBody?(node: Node): any;
    /**CSS classes applied to node wrapper*/
    getNodeCSSClasses?(node: Node): string;
    /**Custom header buttons/controls*/
    getHeaderActions?(node: Node): HeaderAction[];
    /**Get domain-specific node component - returns component class or null*/
    getNodeComponent?(category: string): any;
};

export type HeaderAction = {
    id: string;
    icon?: string;
    label: string;
    title: string;
    disabled?: boolean;
    handler: (node: Node) => void | Promise<void>;
};

export type IInputControlRenderer = {
    canHandle(inputType: string): boolean;
    getComponent(): any;
    getDefaultValue(input: NodeInput): any;
};

export type IDomainConfig = {
    typeResolver: ITypeResolver;
    connectionHandler: IConnectionHandler;
    nodeRenderer?: INodeRenderer;
    inputControlRenderers?: Map<string, IInputControlRenderer>;
    socketColorMap?: Map<string, string>;
    allowSubgraphs?: boolean;
};

export type ConnectionStartInfo = {
    nodeId: number;
    socketId: string;
    socketType: string;
    type: 'input' | 'output';
};

export type ConnectionPreviewInfo = {
    path: string;
    color: string;
};

export type InteractionState = {
    isConnecting: boolean;
    isPanning: boolean;
    connectionStart: ConnectionStartInfo | null;
    connectionPreview: ConnectionPreviewInfo | null;
    selectedConnectionId: number | null;
    snapTarget: ConnectionSnapTarget | null;
};

export type CategoryState = {
    name: string;
    expanded: boolean;
    nodes: NodeDefinition[];
};

export type ViewportState = {
    zoom: number;
    panX: number;
    panY: number;
};

export type SocketEvent = {
    nodeId: number;
    socketId: string;
    socketType: string;
    type: 'input' | 'output' | 'disconnect';
    event: MouseEvent;
    socketPos?: { x: number; y: number };
    connectionId?: number;
};

export type InputValueChangeEvent = {
    nodeId: number;
    inputName: string;
    value: any;
    inputType: string;
};

export type NodeDrillDownEvent = {
    nodeUuid: string;
    nodeId: number;
    nodeLabel: string;
};

export type SocketType = 'input' | 'output';

export type ConnectionSnapTarget = {
    nodeId: number;
    socketId: string;
    socketType: SocketType;
    worldPosition: { x: number; y: number };
    distance: number;
};

export type StableUuid = string;

export type PersistedGraphNode = {
    uuid: StableUuid;
    name: string;
    category: string;
    nodeDefId: string;
    kind: NodeKind;
    position: { x: number; y: number };
    subgraphId?: string | null;
    collapsed: boolean;
    dataRefs?: Record<string, DataRef>;
    attributes: Record<string, any>;
    inputs: {
        name: string;
        type: string;
        portKey: string;
        value: any;
        connected: boolean;
        attributes: PortAttributes;
    }[];
};

export type PersistedGraphConnection = {
    uuid: StableUuid;
    fromNodeUuid: StableUuid;
    fromPortKey: string;
    toNodeUuid: StableUuid;
    toPortKey: string;
};

export type PersistedGraph = {
    graphUuid: StableUuid;
    objectUuid: StableUuid;
    domain: 'Geometry' | 'Modeling' | 'Material' | string;
    displayNodeUuid?: string | null;
    parentGraphId?: string | null;
    ownerNodeUuid?: string | null;
    nodes: PersistedGraphNode[];
    connections: PersistedGraphConnection[];
    interface?: NodeGraphInterface;
};

export type PersistedSceneDocument = {
    schema_version: number;
    scene_uuid: StableUuid;
    objects: {
        objectUuid: StableUuid;
        name: string;
        graphs: {
            geometry?: StableUuid;
            modeling?: StableUuid;
            material?: StableUuid;
        };
    }[];
    graphs: PersistedGraph[];
};

/** One row of the flattened pre-order scene tree (mirrors Rust `SceneOutlinerNode`). */
export type SceneOutlinerNode = {
    key: string;
    kind: NodeKind;
    id: number;
    depth: number;
    name: string;
    visible: boolean;
    /** Mesh rows only: this is the object's displayed mesh. */
    active: boolean;
    childCount: number;
};
