import { inject, Injectable } from '@angular/core';
import {
    Node,
    NodeConnection,
    NodeInput,
    NodeOutput,
    NodePosition,
    SubgraphData,
} from '@core/domains/node-graph/types/node-graph.types';
import { MaterialXWasmService } from '@core/domains/materialx/services/materialx-wasm.service';
import { GraphCoreService } from '@core/domains/node-graph/services/graph-core.service';
import { GraphSessionService } from '@core/domains/node-graph/services/graph-session.service';

@Injectable()
export class MaterialXNodeOperationsService {
    private readonly graphCoreService = inject(GraphCoreService);
    private readonly graphSessionService = inject(GraphSessionService);
    private readonly materialXWasmService = inject(MaterialXWasmService);
    private _materialXDoc: any = null;
    private nodeMap = new Map<number, any>();

    private readonly TYPE_DEFAULTS: Record<string, any> = {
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

    onWasmReady(): void {
        if (this._materialXDoc) {
            return;
        }
        const doc = this.materialXWasmService.getDocument;
        if (!doc) {
            throw new Error(
                'MaterialXNodeOperationsService.onWasmReady() called before MaterialXWasmService finished initializing.',
            );
        }
        doc.setColorSpace('lin_rec709');
        this._materialXDoc = doc;
    }

    /**
     * All internal reads go through this getter instead of the old
     * `this.materialXDoc` field. Throws loudly instead of NPE-ing if
     * something tries to use the doc before onWasmReady() ran.
     */
    private get materialXDoc(): any {
        if (!this._materialXDoc) {
            throw new Error(
                'MaterialX document accessed before initialization. Ensure onWasmReady() was called after MaterialXWasmService.initialize().',
            );
        }
        return this._materialXDoc;
    }

    get getNodeMap() {
        return this.nodeMap;
    }

    private addNodeGraphInstance(nodeGraph: any, nodeId: number, nodeName: string, position: NodePosition): number {
        const instanceName = this.materialXDoc.createValidChildName(nodeName);
        const nodeGraphInstance = this.materialXDoc.addNodeGraph(instanceName);
        if (nodeGraph.hasNodeDefString()) {
            nodeGraphInstance.setNodeDefString(nodeGraph.getNodeDefString());
        }

        const originalNodes = nodeGraph.getNodes();
        const nodeMapping = new Map<string, any>();

        originalNodes.forEach((originalNode: any) => {
            const newNodeName = this.materialXDoc.createValidChildName(originalNode.getName());
            const newNode = nodeGraphInstance.addNode(originalNode.getCategory(), newNodeName, originalNode.getType());

            const inputs = originalNode.getInputs();
            inputs.forEach((input: any) => {
                const newInput = newNode.addInput(input.getName(), input.getType());

                const attributeNames = input.getAttributeNames();
                attributeNames.forEach((attrName: string) => {
                    if (!['name', 'type'].includes(attrName)) {
                        newInput.setAttribute(attrName, input.getAttribute(attrName));
                    }
                });

                if (input.hasInterfaceName()) {
                    newInput.setConnectedInterfaceName(input.getInterfaceName());
                } else if (input.hasValue()) {
                    newInput.copyContentFrom(input);
                }
            });

            nodeMapping.set(originalNode.getName(), newNode);
        });

        originalNodes.forEach((originalNode: any) => {
            const newNode = nodeMapping.get(originalNode.getName());
            if (!newNode) {
                return;
            }

            const inputs = originalNode.getInputs();
            inputs.forEach((input: any) => {
                if (input.hasNodeName() && !input.hasInterfaceName()) {
                    const sourceNodeName = input.getNodeName();
                    const targetSourceNode = nodeMapping.get(sourceNodeName);
                    if (targetSourceNode) {
                        const newInput = newNode.getInput(input.getName());
                        if (newInput) {
                            newNode.setConnectedNode(input.getName(), targetSourceNode);
                        }
                    }
                }
            });
        });

        const interfaceInputs = nodeGraph.getInputs();
        interfaceInputs.forEach((originalInput: any) => {
            const newInterfaceInput = nodeGraphInstance.addInput(originalInput.getName(), originalInput.getType());

            const attributeNames = originalInput.getAttributeNames();
            attributeNames.forEach((attrName: string) => {
                if (!['name', 'type'].includes(attrName)) {
                    newInterfaceInput.setAttribute(attrName, originalInput.getAttribute(attrName));
                }
            });

            if (originalInput.hasValue()) {
                newInterfaceInput.copyContentFrom(originalInput);
            }
        });

        const interfaceOutputs = nodeGraph.getOutputs();
        interfaceOutputs.forEach((originalOutput: any) => {
            const newInterfaceOutput = nodeGraphInstance.addOutput(originalOutput.getName(), originalOutput.getType());

            if (originalOutput.hasNodeName()) {
                const sourceNode = nodeMapping.get(originalOutput.getNodeName());
                if (sourceNode) {
                    if (originalOutput.hasOutputString()) {
                        newInterfaceOutput.setConnectedNode(sourceNode, originalOutput.getOutputString());
                    } else {
                        newInterfaceOutput.setConnectedNode(sourceNode);
                    }
                }
            }
        });

        const discoveredInterfaceInputs = new Map<string, string>(); // name -> type

        const instanceNodes = nodeGraphInstance.getNodes();
        instanceNodes.forEach((internalNode: any) => {
            const inputs = internalNode.getInputs();
            inputs.forEach((input: any) => {
                if (input.hasInterfaceName()) {
                    const interfaceName = input.getInterfaceName();
                    const interfaceType = input.getType();

                    if (!discoveredInterfaceInputs.has(interfaceName)) {
                        discoveredInterfaceInputs.set(interfaceName, interfaceType);
                    }
                }
            });
        });

        const inputs: NodeInput[] = [];

        discoveredInterfaceInputs.forEach((type, inputName) => {
            const existingInput = nodeGraphInstance.getInput(inputName);

            inputs.push({
                id: `${inputName}-${type}`,
                name: inputName,
                type: type,
                value:
                    existingInput && existingInput.hasValue()
                        ? this.getNodeValue(existingInput)
                        : this.TYPE_DEFAULTS[type] || null,
                connected: false,
                attributes: existingInput ? this.getAttributes(existingInput) : {},
            });
        });

        const outputs = interfaceOutputs.map((output: any) => ({
            id: this.graphCoreService.generateNodeId(),
            name: output.getName(),
            type: output.getType(),
            connections: [],
            attributes: this.getAttributes(output),
        }));

        this.nodeMap.set(nodeId, nodeGraphInstance);

        const node: Node = {
            uuid: this.graphCoreService.generateNodeUuid(),
            nodeId: nodeId,
            name: nodeName,
            category: 'nodegraph',
            nodeDefId: nodeGraph.getName(),
            kind: 'material',
            position,
            inputs,
            outputs,
            collapsed: false,
        };

        this.graphSessionService.addNode(node);
        return nodeId;
    }

    refreshNodeGraphInterfaces(nodeId: number): void {
        const materialXNode = this.nodeMap.get(nodeId);
        if (!materialXNode || !(materialXNode instanceof this.materialXWasmService.module.NodeGraph)) {
            return;
        }

        const node = this.graphSessionService.currentGraph.nodes.get(nodeId);
        if (!node) {
            return;
        }

        const existingInputIds = new Map<string, string>();
        const existingOutputIds = new Map<string, string>();

        node.inputs.forEach((input) => existingInputIds.set(input.name, input.id));
        node.outputs.forEach((output) => existingOutputIds.set(output.name, output.id));

        node.inputs = [];
        node.outputs = [];

        const discoveredInterfaceInputs = new Map<string, string>(); // name -> type

        const internalNodes = materialXNode.getNodes();
        internalNodes.forEach((internalNode: any) => {
            const inputs = internalNode.getInputs();
            inputs.forEach((input: any) => {
                if (input.hasInterfaceName()) {
                    const interfaceName = input.getInterfaceName();
                    const interfaceType = input.getType();

                    if (!discoveredInterfaceInputs.has(interfaceName)) {
                        discoveredInterfaceInputs.set(interfaceName, interfaceType);
                    }
                }
            });
        });

        discoveredInterfaceInputs.forEach((type, inputName) => {
            const existingInput = materialXNode.getInput(inputName);

            node.inputs.push({
                id: existingInputIds.get(inputName)!,
                name: inputName,
                type: type,
                value:
                    existingInput && existingInput.hasValue()
                        ? this.getNodeValue(existingInput)
                        : this.TYPE_DEFAULTS[type] || null,
                connected: false,
                attributes: existingInput ? this.getAttributes(existingInput) : {},
            });
        });

        const interfaceOutputs = materialXNode.getOutputs();
        interfaceOutputs.forEach((output: any) => {
            const outputName = output.getName();
            node.outputs.push({
                id: existingOutputIds.get(outputName) || `${outputName}-${output.getType()}`,
                name: outputName,
                type: output.getType(),
                connections: [],
                attributes: this.getAttributes(output),
            });
        });

        const graph = this.graphSessionService.currentGraph;

        node.outputs.forEach((output) => {
            const connections = Array.from(graph.connections.values()).filter(
                (conn) => conn.fromNodeId === nodeId && conn.fromOutputId === output.id,
            );
            output.connections = connections.map((conn) => conn.toInputId);
        });

        node.inputs.forEach((input) => {
            const connection = Array.from(graph.connections.values()).find(
                (conn) => conn.toNodeId === nodeId && conn.toInputId === input.id,
            );
            if (connection) {
                input.connected = true;
                input.connectionId = connection.connectionId;
            }
        });

        // this.graphCoreService['graphSubject'].next(this.graphCoreService.currentGraph);
    }

    addStandaloneIO(
        nodeGraph: any,
        nodeDefId: string,
        nodeId: number,
        position: NodePosition,
        nodeName: string,
        category: string,
        type: string,
    ): number {
        const instanceName = nodeGraph.createValidChildName(nodeName);
        let materialXNode: any;
        let inputs: NodeInput[] = [];
        let outputs: NodeOutput[] = [];

        if (category === 'input') {
            materialXNode = nodeGraph.addInput(instanceName, type);
            this.setValue(materialXNode, type, instanceName, 'input', null, null);
            inputs = [
                {
                    id: `${nodeId}_input_value`,
                    name: 'value',
                    type: type,
                    value: this.TYPE_DEFAULTS[type] || null,
                    connected: false,
                },
            ];
            outputs = [
                {
                    id: `${nodeId}_output_out`,
                    name: 'out',
                    type: type,
                    connections: [],
                },
            ];
        } else if (category === 'output') {
            materialXNode = nodeGraph.addOutput(instanceName, type);
            inputs = [
                {
                    id: `${nodeId}_input_in`,
                    name: 'in',
                    type: type,
                    value: this.TYPE_DEFAULTS[type] || null,
                    connected: false,
                },
            ];
            outputs = [
                {
                    id: `${nodeId}_output_out`,
                    name: 'out',
                    type: type,
                    connections: [],
                },
            ];
        }

        this.nodeMap.set(nodeId, materialXNode);

        const node: Node = {
            uuid: this.graphCoreService.generateNodeUuid(),
            nodeId,
            name: instanceName,
            category: category,
            kind: 'material',
            nodeDefId,
            position,
            inputs,
            outputs,
            collapsed: false,
        };

        this.graphSessionService.addNode(node);
        return nodeId;
    }

    getCurrentNodeGraph(): any | null {
        const currentObjectUuid = this.graphSessionService.currentObjectUuid();
        if (!currentObjectUuid) {
            return null;
        }

        if (currentObjectUuid.endsWith('_subgraph')) {
            const parentNodeId = Number(currentObjectUuid.replace('_subgraph', ''));
            return this.nodeMap.get(parentNodeId);
        }

        return null;
    }

    addNode(nodeDefId: string, position: NodePosition, name: string, category: string, type: string): number {
        const nodeId = this.graphCoreService.generateNodeId();
        const nodeName = name || `Node_${nodeId}`;
        const currentNodeGraph = this.getCurrentNodeGraph();

        if (category === 'input' || category === 'output') {
            if (currentNodeGraph) {
                return this.addStandaloneIO(currentNodeGraph, nodeDefId, nodeId, position, nodeName, category, type);
            } else {
                return this.addStandaloneIO(this.materialXDoc, nodeDefId, nodeId, position, nodeName, category, type);
            }
        }

        const nodeGraphs = this.materialXDoc.getNodeGraph(nodeDefId);
        if (nodeGraphs && !this.graphSessionService.isInSubgraph) {
            return this.addNodeGraphInstance(nodeGraphs, nodeId, nodeDefId, position);
        }

        const nodeDef = this.materialXDoc.getNodeDef(nodeDefId);
        if (!nodeDef) {
            return -1;
        }

        let materialXNode;
        if (currentNodeGraph) {
            materialXNode = currentNodeGraph.addNodeInstance(nodeDef, this.materialXDoc.createValidChildName(nodeName));
        } else {
            materialXNode = this.materialXDoc.addNodeInstance(
                nodeDef,
                this.materialXDoc.createValidChildName(nodeName),
            );
        }

        this.nodeMap.set(nodeId, materialXNode);

        const inputs = this.extractInputsFromMaterialXNode(nodeDef, materialXNode);
        const outputs = this.extractOutputsFromMaterialXNode(nodeDef, materialXNode);

        const node: Node = {
            uuid: this.graphCoreService.generateNodeUuid(),
            nodeId: nodeId,
            name: nodeName,
            category: nodeDef.getNodeGroup(),
            kind: 'material',
            nodeDefId,
            position,
            inputs,
            outputs,
            collapsed: false,
        };

        this.graphSessionService.addNode(node);
        return nodeId;
    }

    removeNode(nodeId: number): void {
        const materialXItem = this.nodeMap.get(nodeId);
        if (materialXItem) {
            this.materialXDoc.removeChild(materialXItem.getName());
            this.nodeMap.delete(nodeId);
        }

        this.graphSessionService.removeNode(nodeId);
    }

    updateNodeInputValue(nodeId: number, inputName: string, value: any, type: string): void {
        const materialXNode = this.getMaterialXNodeInCurrentContext(nodeId);
        const actualValue = type === 'string' ? value?.xmlValue || value : value;

        if (materialXNode) {
            const input = materialXNode.getInput(inputName);
            if (input && !input.getConnectedNode()) {
                this.setValue(materialXNode, type, inputName, 'input', actualValue, null);
                this.graphSessionService.updateNodeInputValue(nodeId, inputName, actualValue);
            }
        }
    }

    private createVectorOrMatrix(type: string, value: any): any {
        const mx = this.materialXWasmService.module;
        const constructors: Record<string, any> = {
            vector2: mx.Vector2,
            vector3: mx.Vector3,
            vector4: mx.Vector4,
            color3: mx.Color3,
            color4: mx.Color4,
            matrix33: mx.Matrix33,
            matrix44: mx.Matrix44,
        };

        return constructors[type] ? new constructors[type](...value) : value;
    }

    private setValue(
        target: any,
        type: string,
        name: string,
        mode: 'input' | 'output',
        value?: any,
        materialXNode?: any,
    ): void {
        const safeValue = mode === 'input' ? (value ?? this.TYPE_DEFAULTS[type]) : value;

        const actualTarget = mode === 'output' ? materialXNode.addOutput(name, type) : target;

        const inputHandlers: Record<string, (val: any) => void> = {
            integer: (v) => {
                try {
                    actualTarget.setInputValueInteger(name, v);
                } catch {
                    actualTarget.setValueInteger(v);
                }
            },
            float: (v) => {
                try {
                    actualTarget.setInputValueFloat(name, v);
                } catch {
                    actualTarget.setValueFloat(v);
                }
            },
            boolean: (v) => {
                try {
                    actualTarget.setInputValueBoolean(name, v);
                } catch {
                    actualTarget.setValueBoolean(v);
                }
            },
            vector2: (v) => {
                try {
                    actualTarget.setInputValueVector2(name, this.createVectorOrMatrix(type, v));
                } catch {
                    actualTarget.setValueVector2(this.createVectorOrMatrix(type, v));
                }
            },
            vector3: (v) => {
                try {
                    actualTarget.setInputValueVector3(name, this.createVectorOrMatrix(type, v));
                } catch {
                    actualTarget.setValueVector3(this.createVectorOrMatrix(type, v));
                }
            },
            vector4: (v) => {
                try {
                    actualTarget.setInputValueVector4(name, this.createVectorOrMatrix(type, v));
                } catch {
                    actualTarget.setValueVector4(this.createVectorOrMatrix(type, v));
                }
            },
            color3: (v) => {
                try {
                    actualTarget.setInputValueColor3(name, this.createVectorOrMatrix(type, v));
                } catch {
                    actualTarget.setValueColor3(this.createVectorOrMatrix(type, v));
                }
            },
            color4: (v) => {
                try {
                    actualTarget.setInputValueColor4(name, this.createVectorOrMatrix(type, v));
                } catch {
                    actualTarget.setValueColor4(this.createVectorOrMatrix(type, v));
                }
            },
            matrix33: (v) => {
                try {
                    actualTarget.setInputValueMatrix33(name, this.createVectorOrMatrix(type, v));
                } catch {
                    actualTarget.setValueMatrix33(this.createVectorOrMatrix(type, v));
                }
            },
            matrix44: (v) => {
                try {
                    actualTarget.setInputValueMatrix44(name, this.createVectorOrMatrix(type, v));
                } catch {
                    actualTarget.setValueMatrix44(this.createVectorOrMatrix(type, v));
                }
            },
            filename: (v) => {
                try {
                    actualTarget.setInputValueString(name, v, type);
                } catch {
                    actualTarget.setValueString(v, type);
                }
            },
            string: (v) => {
                try {
                    actualTarget.setInputValueString(name, v, type);
                } catch {
                    actualTarget.setValueString(v);
                }
            },
        };

        const outputHandlers: Record<string, (val: any) => void> = {
            integer: (v) => actualTarget.setValueInteger(v, type),
            float: (v) => actualTarget.setValueFloat(v, type),
            boolean: (v) => actualTarget.setValueBoolean(v, type),
            vector2: (v) => actualTarget.setValueVector2(this.createVectorOrMatrix(type, v), type),
            vector3: (v) => actualTarget.setValueVector3(this.createVectorOrMatrix(type, v), type),
            vector4: (v) => actualTarget.setValueVector4(this.createVectorOrMatrix(type, v), type),
            color3: (v) => actualTarget.setValueColor3(this.createVectorOrMatrix(type, v), type),
            color4: (v) => actualTarget.setValueColor4(this.createVectorOrMatrix(type, v), type),
            matrix33: (v) => actualTarget.setValueMatrix33(this.createVectorOrMatrix(type, v), type),
            matrix44: (v) => actualTarget.setValueMatrix44(this.createVectorOrMatrix(type, v), type),
            filename: (v) => actualTarget.setAttribute('value', v),
            string: (v) => actualTarget.setValueString(v),
        };

        const handlers = mode === 'input' ? inputHandlers : outputHandlers;

        if (handlers[type]) {
            handlers[type](safeValue);
        } else {
            const fallbackValue = safeValue ?? '';
            if (mode === 'input') {
                try {
                    actualTarget.setInputValueString(name, fallbackValue, type);
                } catch {
                    actualTarget.setValueString(fallbackValue, type);
                }
            } else {
                actualTarget.setAttribute('value', fallbackValue);
            }
        }
    }

    private extractInputsFromMaterialXNode(nodeDef: any, materialXNode: any): NodeInput[] {
        const inputs: NodeInput[] = [];
        const processedInputs = new Set<string>();

        const collectInputsFromNodeDef = (currentNodeDef: any): void => {
            if (!currentNodeDef) {
                return;
            }

            if (currentNodeDef.hasInheritString()) {
                const inheritedNodeDef = this.materialXDoc.getNodeDef(currentNodeDef.getInheritString());
                if (inheritedNodeDef) {
                    collectInputsFromNodeDef(inheritedNodeDef);
                }
            }

            const nodeInputs = currentNodeDef.getInputs() as any[];
            nodeInputs.forEach((input: any) => {
                const inputName = input.getName();

                if (!materialXNode.getInput(inputName)) {
                    materialXNode.addInputFromNodeDef(inputName);
                }

                if (input.getValue() === null) {
                    this.setValue(materialXNode, input.getType(), inputName, 'input', null, null);
                }

                const existingIndex = inputs.findIndex((inp) => inp.name === inputName);
                const inputData = {
                    id: existingIndex >= 0 ? inputs[existingIndex].id : `${inputName}-${input.getType()}`,
                    name: inputName,
                    type: input.getType(),
                    value: this.getNodeValue(input),
                    connected: !!input.getConnectedNode(),
                    attributes: this.getAttributes(input),
                };

                if (existingIndex >= 0) {
                    inputs[existingIndex] = inputData;
                } else {
                    inputs.push(inputData);
                }

                processedInputs.add(inputName);
            });
        };

        collectInputsFromNodeDef(nodeDef);

        return inputs;
    }

    addCustomNodeGraph(nodeGraphName: string, position: NodePosition): number {
        const nodeId = this.graphCoreService.generateNodeId();

        const nodeGraph = this.materialXDoc.addNodeGraph(nodeGraphName);

        this.nodeMap.set(nodeId, nodeGraph);

        const node: Node = {
            uuid: this.graphCoreService.generateNodeUuid(),
            nodeId: nodeId,
            name: nodeGraphName,
            category: 'nodegraph',
            nodeDefId: nodeGraphName,
            kind: 'material',
            position,
            inputs: [],
            outputs: [],
            collapsed: false,
        };

        this.graphSessionService.addNode(node);
        return nodeId;
    }

    private extractOutputsFromMaterialXNode(nodeDef: any, materialXNode: any): NodeOutput[] {
        const outputs: NodeOutput[] = [];
        const processedOutputs = new Set<string>();

        const collectOutputsFromNodeDef = (currentNodeDef: any): void => {
            if (!currentNodeDef) {
                return;
            }

            if (currentNodeDef.hasInheritString()) {
                const inheritedNodeDef = this.materialXDoc.getNodeDef(currentNodeDef.getInheritString());
                if (inheritedNodeDef) {
                    collectOutputsFromNodeDef(inheritedNodeDef);
                }
            }

            const nodeOutputs = currentNodeDef.getOutputs() as any[];
            nodeOutputs.forEach((output: any) => {
                const outputName = output.getName();

                if (output.getValue() !== null) {
                    this.setValue(
                        null,
                        output.getType(),
                        outputName,
                        'output',
                        this.getNodeValue(output),
                        materialXNode,
                    );
                    materialXNode.getOutput(outputName);
                } else {
                    if (!materialXNode.getOutput(outputName)) {
                        materialXNode.addOutput(outputName, output.getType());
                    }
                }

                const existingIndex = outputs.findIndex((out) => out.name === outputName);
                const outputData = {
                    id: existingIndex >= 0 ? outputs[existingIndex].id : `${outputName}-${output.getType()}`,
                    name: outputName,
                    type: output.getType(),
                    connections: existingIndex >= 0 ? outputs[existingIndex].connections : [],
                    attributes: this.getAttributes(output),
                };

                if (existingIndex >= 0) {
                    outputs[existingIndex] = outputData;
                } else {
                    outputs.push(outputData);
                }

                processedOutputs.add(outputName);
            });
        };

        collectOutputsFromNodeDef(nodeDef);

        return outputs;
    }

    getAttributes(io: any) {
        const attributes: Record<string, any> = {};
        const attributeNames = io.getAttributeNames() as string[];

        attributeNames.forEach((attrName: string) => {
            if (!['name', 'type', 'value'].includes(attrName)) {
                attributes[attrName] = io.getAttribute(attrName);
            }
        });

        return attributes;
    }

    private getNodeValue(materialXNode: any): any {
        if (!materialXNode.hasValue()) {
            return undefined;
        }

        const type = materialXNode.getType();
        const value = materialXNode.getValue();
        const data = value.getData();

        const typeToSize: Record<string, number> = {
            vector2: 2,
            vector3: 3,
            color3: 3,
            vector4: 4,
            color4: 4,
            matrix33: 3,
            matrix44: 4,
        };

        const size = typeToSize[type];
        if (size !== undefined) {
            const result = [];
            if (type !== 'matrix33' && type !== 'matrix44') {
                for (let i = 0; i < size; i++) {
                    result.push(data.getItem(i));
                }
            } else {
                for (let i = 0; i < size; i++) {
                    for (let j = 0; j < size; j++) {
                        result.push(data.getItem(i, j));
                    }
                }
            }
            return result;
        }

        return data;
    }

    autoArrangeNodes(nodes: Node[]): void {
        if (nodes.length === 0) {
            return;
        }

        const HORIZONTAL_SPACING = 500;
        const VERTICAL_SPACING = 500;
        const MARGIN = 100;

        const outgoing = new Map<number, number[]>();
        const incoming = new Map<number, number[]>();
        const inDegree = new Map<number, number>();

        nodes.forEach((node) => {
            outgoing.set(node.nodeId, []);
            incoming.set(node.nodeId, []);
            inDegree.set(node.nodeId, 0);
        });

        const connections = this.graphSessionService.currentGraph.connections;
        connections.forEach((conn) => {
            if (nodes.some((n) => n.nodeId === conn.fromNodeId) && nodes.some((n) => n.nodeId === conn.toNodeId)) {
                outgoing.get(conn.fromNodeId)!.push(conn.toNodeId);
                incoming.get(conn.toNodeId)!.push(conn.fromNodeId);
                inDegree.set(conn.toNodeId, inDegree.get(conn.toNodeId)! + 1);
            }
        });

        const sourceNodes = nodes.filter((node) => inDegree.get(node.nodeId) === 0);
        const nodeLevels = new Map<number, number>();
        const processedPaths = new Set<string>();

        sourceNodes.forEach((source) => {
            this.traceFlowPaths(source.nodeId, 0, outgoing, nodeLevels, processedPaths);
        });

        nodes.forEach((node) => {
            if (!nodeLevels.has(node.nodeId)) {
                nodeLevels.set(node.nodeId, 0);
            }
        });
        const levelGroups = new Map<number, number[]>();
        const maxLevel = Math.max(...Array.from(nodeLevels.values()));

        for (let level = 0; level <= maxLevel; level++) {
            levelGroups.set(level, []);
        }

        nodeLevels.forEach((level, nodeId) => {
            levelGroups.get(level)!.push(nodeId);
        });

        levelGroups.forEach((nodeIds, level) => {
            nodeIds.sort((a, b) => {
                const aPrevConnections = incoming
                    .get(a)!
                    .filter((sourceId) => nodeLevels.get(sourceId)! < level).length;
                const bPrevConnections = incoming
                    .get(b)!
                    .filter((sourceId) => nodeLevels.get(sourceId)! < level).length;

                if (aPrevConnections !== bPrevConnections) {
                    return bPrevConnections - aPrevConnections;
                }

                const aNextConnections = outgoing
                    .get(a)!
                    .filter((targetId) => nodeLevels.get(targetId)! > level).length;
                const bNextConnections = outgoing
                    .get(b)!
                    .filter((targetId) => nodeLevels.get(targetId)! > level).length;

                return bNextConnections - aNextConnections;
            });
        });

        levelGroups.forEach((nodeIds, level) => {
            const x = MARGIN + level * HORIZONTAL_SPACING;
            const totalHeight = (nodeIds.length - 1) * VERTICAL_SPACING;
            const startY = MARGIN + Math.max(50, (800 - totalHeight) / 2);

            nodeIds.forEach((nodeId, index) => {
                const y = startY + index * VERTICAL_SPACING;
                const node = nodes.find((n) => n.nodeId === nodeId)!;

                node.position = { x, y };
                this.graphSessionService.updateNodePosition(node.nodeId, node.position);
            });
        });
    }

    private traceFlowPaths(
        nodeId: number,
        currentLevel: number,
        outgoing: Map<number, number[]>,
        nodeLevels: Map<number, number>,
        processedPaths: Set<string>,
    ): void {
        const existingLevel = nodeLevels.get(nodeId) || 0;
        nodeLevels.set(nodeId, Math.max(existingLevel, currentLevel));

        const pathKey = `${nodeId}-${currentLevel}`;
        if (processedPaths.has(pathKey)) {
            return;
        }
        processedPaths.add(pathKey);

        const children = outgoing.get(nodeId) || [];
        children.forEach((childId) => {
            this.traceFlowPaths(childId, currentLevel + 1, outgoing, nodeLevels, processedPaths);
        });
    }

    private createInputsDirectlyFromInternalNode(internalNode: any): NodeInput[] {
        const inputs: NodeInput[] = [];
        const nodeInputs = internalNode.getInputs();

        nodeInputs.forEach((input: any) => {
            inputs.push({
                id: `${input.getName()}`,
                name: input.getName(),
                type: input.getType(),
                value: this.getNodeValue(input),
                connected: !!input.getConnectedNode(),
                attributes: this.getAttributes(input),
            });
        });

        return inputs;
    }

    private createOutputsDirectlyFromInternalNode(internalNode: any): NodeOutput[] {
        const outputs: NodeOutput[] = [];

        outputs.push({
            id: `${internalNode.getName()}-${internalNode.getType()}`,
            name: 'out',
            type: internalNode.getType() || 'float',
            connections: [],
            attributes: {},
        });

        const instanceOutputs = internalNode.getOutputs();
        instanceOutputs.forEach((output: any) => {
            if (output.getName() !== 'out') {
                outputs.push({
                    id: `${output.getName()}-${output.getType()}`,
                    name: output.getName(),
                    type: output.getType(),
                    connections: [],
                    attributes: this.getAttributes(output),
                });
            }
        });

        return outputs;
    }

    getMaterialXNodeInCurrentContext(nodeId: number): any | null {
        // First try direct lookup
        let materialXNode = this.nodeMap.get(nodeId);

        if (materialXNode) {
            return materialXNode;
        }

        // If we're in a subgraph, look inside the parent nodegraph
        const currentNodeGraph = this.getCurrentNodeGraph();
        if (currentNodeGraph) {
            const internalNodes = currentNodeGraph.getNodes();
            const graphNode = this.graphSessionService.currentGraph.nodes.get(nodeId);

            if (graphNode) {
                // Find the internal node by matching the name
                internalNodes.forEach((internalNode: any) => {
                    if (internalNode.getName() === graphNode.name) {
                        materialXNode = internalNode;
                    }
                });
            }
        }

        return materialXNode;
    }

    getSubgraphNodes(nodeId: number): SubgraphData {
        const materialXNode = this.nodeMap.get(nodeId);
        if (!materialXNode || !(materialXNode instanceof this.materialXWasmService.module.NodeGraph)) {
            return { nodes: [], connections: [] };
        }

        const nodes: Node[] = [];
        const connections: NodeConnection[] = [];
        const nodeIdMapping = new Map<string, number>();

        const internalNodes = materialXNode.getNodes();

        internalNodes.forEach((internalNode: any) => {
            const graphNodeId = this.graphCoreService.generateNodeId();
            const materialXNodeName = internalNode.getName();

            nodeIdMapping.set(materialXNodeName, graphNodeId);

            const inputs = this.createInputsDirectlyFromInternalNode(internalNode);
            const outputs = this.createOutputsDirectlyFromInternalNode(internalNode);

            const graphNode: Node = {
                uuid: this.graphCoreService.generateNodeUuid(),
                nodeId: graphNodeId,
                name: materialXNodeName,
                category: internalNode.getCategory(),
                kind: 'material',
                nodeDefId: internalNode.getCategory(),
                position: {
                    x: 100,
                    y: 100,
                },
                inputs,
                outputs,
                collapsed: false,
            };

            nodes.push(graphNode);
        });

        const discoveredInterfaceInputs = new Map<string, string>();

        internalNodes.forEach((internalNode: any) => {
            const inputs = internalNode.getInputs();
            inputs.forEach((input: any) => {
                if (input.hasInterfaceName()) {
                    const interfaceName = input.getInterfaceName();
                    const interfaceType = input.getType();

                    if (!discoveredInterfaceInputs.has(interfaceName)) {
                        discoveredInterfaceInputs.set(interfaceName, interfaceType);
                    }
                }
            });
        });

        discoveredInterfaceInputs.forEach((type, inputName) => {
            const graphNodeId = this.graphCoreService.generateNodeId();

            nodeIdMapping.set(inputName, graphNodeId);

            const graphNode: Node = {
                uuid: this.graphCoreService.generateNodeUuid(),
                nodeId: graphNodeId,
                name: inputName,
                category: 'input',
                kind: 'material',
                nodeDefId: type,
                position: { x: 100, y: 100 },
                inputs: [
                    {
                        id: `${type}`,
                        name: 'value',
                        type: type,
                        value: this.TYPE_DEFAULTS[type] || null,
                        connected: false,
                    },
                ],
                outputs: [
                    {
                        id: `${type}`,
                        name: 'out',
                        type: type,
                        connections: [],
                    },
                ],
                collapsed: false,
            };

            nodes.push(graphNode);
        });

        const interfaceOutputs = materialXNode.getOutputs();
        interfaceOutputs.forEach((interfaceOutput: any) => {
            const graphNodeId = this.graphCoreService.generateNodeId();
            const outputName = interfaceOutput.getName();

            nodeIdMapping.set(outputName, graphNodeId);

            const graphNode: Node = {
                uuid: this.graphCoreService.generateNodeUuid(),
                nodeId: graphNodeId,
                name: outputName,
                category: 'output',
                kind: 'material',
                nodeDefId: interfaceOutput.getType(),
                position: { x: 100, y: 100 },
                inputs: [
                    {
                        id: `${graphNodeId}_input_in`,
                        name: 'in',
                        type: interfaceOutput.getType(),
                        value: null,
                        connected: false,
                    },
                ],
                outputs: [
                    {
                        id: `${graphNodeId}_output_out`,
                        name: 'out',
                        type: interfaceOutput.getType(),
                        connections: [],
                    },
                ],
                collapsed: false,
            };

            nodes.push(graphNode);
        });

        internalNodes.forEach((internalNode: any) => {
            const inputs = internalNode.getInputs();

            inputs.forEach((input: any) => {
                if (input.hasNodeName()) {
                    const sourceNodeName = input.getNodeName();
                    const targetNodeName = internalNode.getName();

                    const sourceGraphId = nodeIdMapping.get(sourceNodeName);
                    const targetGraphId = nodeIdMapping.get(targetNodeName);

                    if (sourceGraphId && targetGraphId) {
                        const sourceNode = nodes.find((n) => n.nodeId === sourceGraphId);
                        const targetNode = nodes.find((n) => n.nodeId === targetGraphId);

                        if (sourceNode && targetNode) {
                            const outputName = input.hasOutputString() ? input.getOutputString() : 'out';
                            const inputName = input.getName();

                            const sourceOutput = sourceNode.outputs.find((o) => o.name === outputName);
                            const targetInput = targetNode.inputs.find((i) => i.name === inputName);

                            if (sourceOutput && targetInput) {
                                const connectionId = this.graphCoreService.generateConnectionId();

                                const connection: NodeConnection = {
                                    uuid: this.graphCoreService.generateConnectionUuid(),
                                    connectionId: connectionId,
                                    fromNodeId: sourceGraphId,
                                    fromNodeUuid: sourceNode.uuid,
                                    fromOutputId: sourceOutput.id,
                                    toNodeId: targetGraphId,
                                    toNodeUuid: targetNode.uuid,
                                    toInputId: targetInput.id,
                                    type: sourceOutput.type,
                                };

                                connections.push(connection);
                                sourceOutput.connections.push(targetInput.id);
                                targetInput.connected = true;
                                targetInput.connectionId = connectionId;
                            }
                        }
                    }
                } else if (input.hasInterfaceName()) {
                    const interfaceName = input.getInterfaceName();
                    const targetNodeName = internalNode.getName();

                    const sourceGraphId = nodeIdMapping.get(interfaceName);
                    const targetGraphId = nodeIdMapping.get(targetNodeName);

                    if (sourceGraphId && targetGraphId) {
                        const sourceNode = nodes.find((n) => n.nodeId === sourceGraphId);
                        const targetNode = nodes.find((n) => n.nodeId === targetGraphId);

                        if (sourceNode && targetNode) {
                            const inputName = input.getName();

                            const sourceOutput = sourceNode.outputs.find((o) => o.name === 'out');
                            const targetInput = targetNode.inputs.find((i) => i.name === inputName);

                            if (sourceOutput && targetInput) {
                                const connectionId = this.graphCoreService.generateConnectionId();

                                const connection: NodeConnection = {
                                    uuid: this.graphCoreService.generateConnectionUuid(),
                                    connectionId: connectionId,
                                    fromNodeId: sourceGraphId,
                                    fromNodeUuid: sourceNode.uuid,
                                    fromOutputId: sourceOutput.id,
                                    toNodeId: targetGraphId,
                                    toNodeUuid: targetNode.uuid,
                                    toInputId: targetInput.id,
                                    type: sourceOutput.type,
                                };

                                connections.push(connection);

                                sourceOutput.connections.push(targetInput.id);
                                targetInput.connected = true;
                                targetInput.connectionId = connectionId;
                            }
                        }
                    }
                }
            });
        });

        interfaceOutputs.forEach((interfaceOutput: any) => {
            if (interfaceOutput.hasNodeName()) {
                const sourceNodeName = interfaceOutput.getNodeName();
                const outputGraphId = nodeIdMapping.get(interfaceOutput.getName());
                const sourceGraphId = nodeIdMapping.get(sourceNodeName);

                if (sourceGraphId && outputGraphId) {
                    const sourceNode = nodes.find((n) => n.nodeId === sourceGraphId);
                    const outputNode = nodes.find((n) => n.nodeId === outputGraphId);

                    if (sourceNode && outputNode) {
                        const outputName = interfaceOutput.hasOutputString()
                            ? interfaceOutput.getOutputString()
                            : 'out';

                        const sourceOutput = sourceNode.outputs.find((o) => o.name === outputName);
                        const targetInput = outputNode.inputs.find((i) => i.name === 'in');

                        if (sourceOutput && targetInput) {
                            const connectionId = this.graphCoreService.generateConnectionId();

                            const connection: NodeConnection = {
                                uuid: this.graphCoreService.generateConnectionUuid(),
                                connectionId: connectionId,
                                fromNodeId: sourceGraphId,
                                fromNodeUuid: sourceNode.uuid,
                                fromOutputId: sourceOutput.id,
                                toNodeId: outputGraphId,
                                toNodeUuid: outputNode.uuid,
                                toInputId: targetInput.id,
                                type: sourceOutput.type,
                            };

                            connections.push(connection);

                            sourceOutput.connections.push(targetInput.id);
                            targetInput.connected = true;
                            targetInput.connectionId = connectionId;
                        }
                    }
                }
            }
        });

        setTimeout(() => {
            this.autoArrangeNodes(nodes);
        }, 100);

        return { nodes, connections };
    }

    clearCaches(): void {
        this.nodeMap.clear();
    }
}
