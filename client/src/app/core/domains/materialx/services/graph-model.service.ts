import { inject, Injectable } from '@angular/core';
import { Node, NodeGraph, NodePosition } from '@core/domains/node-graph/types/node-graph.types';
import { MaterialXShaderService } from '@core/domains/materialx/services/materialx-shader.service';
import { ViewportShadingService } from '@services/viewport-shading.service';
import * as THREE from 'three/webgpu';
import { GraphCoreService } from '@core/domains/node-graph/services/graph-core.service';
import { MaterialXNodeOperationsService } from '@core/domains/materialx/services/graph/materialx-node-operations.service';
import { MaterialAssignmentService } from '@core/domains/materialx/services/graph/material-assignment.service';
import { ShaderIntegrationService } from '@core/domains/materialx/services/graph/shader-integration.service';
import { MaterialXWasmService } from '@core/domains/materialx/services/materialx-wasm.service';
import { ObjectSelectionService } from '@services/selection/object-selection.service';
import { ConnectionCoreService } from '@core/domains/node-graph/services/connection-core.service';
import { GraphSessionService } from '@core/domains/node-graph/services/graph-session.service';

@Injectable()
export class GraphModelService {
    private readonly graphCoreService = inject(GraphCoreService);
    private readonly graphSessionService = inject(GraphSessionService);
    private readonly materialXNodeService = inject(MaterialXNodeOperationsService);
    private readonly connectionCoreService = inject(ConnectionCoreService);
    private readonly materialAssignmentService = inject(MaterialAssignmentService);
    private readonly shaderIntegrationService = inject(ShaderIntegrationService);
    private readonly materialXShaderService = inject(MaterialXShaderService);
    private readonly objectSelectionService = inject(ObjectSelectionService);
    private readonly materialXWasmService = inject(MaterialXWasmService);
    private readonly viewportShadingService = inject(ViewportShadingService);

    get currentGraph(): NodeGraph {
        return this.graphSessionService.currentGraph;
    }

    get currentObjectUuid(): string | null {
        return this.graphSessionService.currentObjectUuid();
    }

    switchToObjectGraph(objectUuid: string): boolean {
        if (this.currentObjectUuid === objectUuid) {
            return false;
        }

        this.graphSessionService.switchToObjectGraph(objectUuid);
        this.shaderIntegrationService.invalidateConnectivityCache();

        return true;
    }

    clearObjectGraph(): void {
        this.graphSessionService.clearObjectGraph();
    }

    addNode(nodeDefId: string, position: NodePosition, name: string, category: string, type: string): number {
        return this.materialXNodeService.addNode(nodeDefId, position, name, category, type);
    }

    removeNode(nodeId: number): void {
        const graph = this.currentGraph;

        this.materialAssignmentService.clearNodeAssignments(nodeId);

        const connectionsToRemove: number[] = [];
        graph.connections.forEach((conn, connId) => {
            if (conn.fromNodeId === nodeId || conn.toNodeId === nodeId) {
                connectionsToRemove.push(connId);
            }
        });

        connectionsToRemove.forEach((connId) => this.removeConnection(connId));

        this.materialXNodeService.removeNode(nodeId);

        this.shaderIntegrationService.invalidateMaterialNodeCache(nodeId);
        this.shaderIntegrationService.invalidateUniformCache(nodeId);
    }

    updateNodePosition(nodeId: number, position: NodePosition): void {
        this.graphSessionService.updateNodePosition(nodeId, position);
    }

    selectNode(nodeId: number, addToSelection = false): void {
        this.graphSessionService.selectNode(nodeId, addToSelection);
    }

    addConnection(fromNodeId: number, fromOutputId: string, toNodeId: number, toInputId: string): number | null {
        const connectionId = this.connectionCoreService.addConnection(fromNodeId, fromOutputId, toNodeId, toInputId);

        if (connectionId) {
            const obj = this.objectSelectionService.getLastSelectedObject() as THREE.Mesh;

            if (obj) {
                const graph = this.currentGraph;
                const toNode = graph.nodes.get(toNodeId);
                const toInput = toNode?.inputs.find((i) => i.id === toInputId);

                const nodeMap = this.materialXNodeService.getNodeMap;
                const toMaterialXNode = nodeMap.get(toNodeId);

                if (toMaterialXNode && toMaterialXNode.getType() === 'material' && toInput?.name === 'surfaceshader') {
                    const [assignName, geomName] = this.materialAssignmentService.createAssignNameAndGeomName(obj);
                    this.materialAssignmentService.assignMaterialToGeometry(obj, assignName, geomName, toNodeId);
                }
            }
        }

        return connectionId;
    }

    removeConnection(connectionId: number): void {
        const graph = this.currentGraph;
        const connection = graph.connections.get(connectionId);

        if (connection) {
            // Get current mesh if needed
            const obj = this.objectSelectionService.getLastSelectedObject() as THREE.Mesh;

            const nodeMap = this.materialXNodeService.getNodeMap;
            const materialXNode = nodeMap.get(connection.toNodeId);
            const toNode = graph.nodes.get(connection.toNodeId);
            const toInput = toNode?.inputs.find((i) => i.id === connection.toInputId);

            if (materialXNode && materialXNode.getType() === 'material' && obj) {
                const assignedGeometry = Array.from(
                    this.materialAssignmentService.getMaterialAssignments.entries(),
                ).find(([assignName, materialNodeId]) => materialNodeId === connection.toNodeId);

                if (assignedGeometry) {
                    const [assignName, geomName] = this.materialAssignmentService.createAssignNameAndGeomName(obj);

                    if (toInput && toInput.name === 'surfaceshader') {
                        this.materialAssignmentService.assignMaterialToGeometry(obj, assignName, geomName, -1);
                    } else if (
                        toInput &&
                        (toInput.name === 'displacementshader' || toInput.name === 'backsurfaceshader')
                    ) {
                        this.materialXShaderService.updateShaderForGeometry(
                            obj,
                            this.viewportShadingService.currentMode(),
                        );
                    }
                }
            }
        }

        this.connectionCoreService.removeConnection(connectionId);
    }

    canConnect(fromNodeId: number, fromOutputId: string, toNodeId: number, toInputId: string): boolean {
        return this.connectionCoreService.canConnect(fromNodeId, fromOutputId, toNodeId, toInputId);
    }

    assignMaterialToGeometry(obj: THREE.Mesh, assignName: string, geomName: string, materialNodeId: number): void {
        this.materialAssignmentService.assignMaterialToGeometry(obj, assignName, geomName, materialNodeId);
    }

    createAssignNameAndGeomName(obj: THREE.Mesh): [string, string] {
        return this.materialAssignmentService.createAssignNameAndGeomName(obj);
    }

    createShaderBallProxy(): any {
        return this.materialAssignmentService.createShaderBallProxy();
    }

    isNodeAssignedToGeometry(nodeId: number): boolean {
        return this.materialAssignmentService.isNodeAssignedToGeometry(nodeId);
    }

    createCustomNodeGraph(obj: THREE.Mesh): number | null {
        const timestamp = Date.now();
        const nodeGraphName = `NG_custom_${timestamp}`;

        const worldPos = { x: 500, y: 200 };

        const nodeId = this.addCustomNodeGraph(nodeGraphName, worldPos);

        if (nodeId) {
            this.selectNode(nodeId);
        }

        return nodeId;
    }

    addCustomNodeGraph(nodeGraphName: string, position: NodePosition): number {
        return this.materialXNodeService.addCustomNodeGraph(nodeGraphName, position);
    }

    enterSubgraph(nodeId: number): boolean {
        const success = this.graphSessionService.enterSubgraph(nodeId);

        if (success) {
            const subgraphData = this.materialXNodeService.getSubgraphNodes(nodeId);
            this.graphSessionService.populateSubgraph(subgraphData.nodes, subgraphData.connections);
        }

        return success;
    }

    exitSubgraph(): boolean {
        const subgraphId = this.currentObjectUuid;

        const success = this.graphSessionService.exitSubgraph();

        if (success && subgraphId && subgraphId.endsWith('_subgraph')) {
            const parentNodeId = Number(subgraphId.replace('_subgraph', ''));
            this.materialXNodeService.refreshNodeGraphInterfaces(parentNodeId);
        }

        return success;
    }

    get isInSubgraph(): boolean {
        return this.graphSessionService.isInSubgraph;
    }

    updateUniformValueDirectly(
        obj: THREE.Mesh,
        nodeId: number,
        inputName: string,
        value: any,
        inputType: string,
    ): void {
        this.shaderIntegrationService.updateUniformValueDirectly(obj, nodeId, inputName, value, inputType);
    }

    get getNodeMap() {
        return this.materialXNodeService.getNodeMap;
    }

    exportMaterialXDocument(exportAll = false): void {
        const mx = this.materialXWasmService.module;
        const doc = this.materialXWasmService.getDocument;

        if (!mx || !doc) {
            console.error('MaterialX module or document not initialized');
            return;
        }

        const exportDoc = mx.createDocument();

        if (exportAll) {
            exportDoc.copyContentFrom(doc);
        } else {
            const currentObjectUuid = this.currentObjectUuid;

            if (!currentObjectUuid) {
                console.error('No current object graph selected');
                return;
            }

            const isInSubgraph = currentObjectUuid.endsWith('_subgraph');

            if (isInSubgraph) {
                const parentNodeId = Number(currentObjectUuid.replace('_subgraph', ''));
                const nodeMap = this.getNodeMap;
                const nodeGraph = nodeMap.get(parentNodeId);

                if (nodeGraph) {
                    const exportedNodeGraph = exportDoc.addNodeGraph(nodeGraph.getName());
                    exportedNodeGraph.copyContentFrom(nodeGraph);
                }
            } else {
                const currentGraph = this.currentGraph;
                const nodeMap = this.getNodeMap;

                currentGraph.nodes.forEach((graphNode) => {
                    const materialXNode = nodeMap.get(graphNode.nodeId);
                    if (materialXNode) {
                        const nodeName = materialXNode.getName();
                        const category = materialXNode.getCategory();

                        if (materialXNode instanceof mx.Node) {
                            const exportedNode = exportDoc.addNode(category, nodeName, materialXNode.getType());
                            exportedNode.copyContentFrom(materialXNode);
                        } else if (materialXNode instanceof mx.NodeGraph) {
                            const exportedNodeGraph = exportDoc.addNodeGraph(nodeName);
                            exportedNodeGraph.copyContentFrom(materialXNode);
                        } else if (materialXNode instanceof mx.Input) {
                            const exportedInput = exportDoc.addInput(nodeName, materialXNode.getType());
                            exportedInput.copyContentFrom(materialXNode);
                        } else if (materialXNode instanceof mx.Output) {
                            const exportedOutput = exportDoc.addOutput(nodeName, materialXNode.getType());
                            exportedOutput.copyContentFrom(materialXNode);
                        }
                    }
                });

                const look = doc.getLook('L_Default');
                if (look) {
                    const exportLook = exportDoc.addLook('L_Default');
                    const materialAssigns = look.getMaterialAssigns();

                    materialAssigns.forEach((assign: any) => {
                        const geom = assign.getGeom();
                        if (geom && geom.includes(currentObjectUuid)) {
                            const exportAssign = exportLook.addMaterialAssign(assign.getName());
                            exportAssign.copyContentFrom(assign);
                        }
                    });
                }
            }
        }

        const dirLight = exportDoc.getNode('dir_light');
        if (dirLight) {
            exportDoc.removeNode('dir_light');
        }

        const xmlString = mx.writeToXmlString(exportDoc);

        const blob = new Blob([xmlString], { type: 'application/xml' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;

        const graphName = this.currentGraph.name.replace(/[^a-zA-Z0-9]/g, '_');
        link.download = `${graphName}_${new Date().getTime()}.mtlx`;

        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);

        exportDoc.delete();
    }

    async importMaterialXToCurrentGraph(xmlContent: string): Promise<void> {
        const mx = this.materialXWasmService.module;
        const doc = this.materialXWasmService.getDocument;

        if (!mx || !doc) {
            console.error('MaterialX module or document not initialized');
            return;
        }

        const currentObjectUuid = this.currentObjectUuid;
        if (!currentObjectUuid) {
            console.error('No current object graph selected');
            return;
        }

        try {
            const importDoc = mx.createDocument();
            await mx.readFromXmlString(importDoc, xmlContent);

            const currentGraph = this.currentGraph;
            const nodesToRemove = Array.from(currentGraph.nodes.keys());

            nodesToRemove.forEach((nodeId) => {
                this.removeNode(nodeId);
            });

            const nodeIdMap = new Map<string, number>();

            const importNodes = importDoc.getNodes();
            importNodes.forEach((node: any) => {
                const nodeName = node.getName();
                const category = node.getCategory();
                const nodeType = node.getType();

                const validName = doc.createValidChildName(nodeName);

                const newNode = doc.addNode(category, validName, nodeType);
                newNode.copyContentFrom(node);

                const newNodeId = this.graphCoreService.generateNodeId();
                nodeIdMap.set(nodeName, newNodeId);

                this.materialXNodeService.getNodeMap.set(newNodeId, newNode);

                const graphNode: Node = {
                    uuid: this.graphCoreService.generateNodeUuid(),
                    nodeId: newNodeId,
                    name: validName,
                    category: nodeType === 'material' ? 'material' : category,
                    nodeDefId: `ND_${category}_${nodeType}`,
                    kind: 'material',
                    position: { x: 100, y: 100 },
                    inputs: [],
                    outputs: [],
                };

                const inputs = newNode.getInputs();
                inputs.forEach((input: any) => {
                    graphNode.inputs.push({
                        id: input.getName(),
                        name: input.getName(),
                        type: input.getType(),
                        value: this.getInputValue(input),
                        connected: !!input.getNodeName(),
                    });
                });

                const outputs = newNode.getOutputs();
                if (outputs && outputs.length > 0) {
                    outputs.forEach((output: any) => {
                        graphNode.outputs.push({
                            id: `${output.getName()}_${output.getType()}`,
                            name: output.getName(),
                            type: output.getType(),
                            connections: [],
                            attributes: this.materialXNodeService['getAttributes'](output),
                        });
                    });
                } else {
                    graphNode.outputs.push({
                        id: `${nodeType}`,
                        name: 'out',
                        type: nodeType,
                        connections: [],
                        attributes: {},
                    });
                }

                this.graphSessionService.addNode(graphNode);
            });

            const importNodeGraphs = importDoc.getNodeGraphs();
            importNodeGraphs.forEach((nodeGraph: any) => {
                const ngName = nodeGraph.getName();
                const validName = doc.createValidChildName(ngName);

                const newNodeGraph = doc.addNodeGraph(validName);
                newNodeGraph.copyContentFrom(nodeGraph);

                const newNodeId = this.graphCoreService.generateNodeId();
                nodeIdMap.set(ngName, newNodeId);

                this.materialXNodeService.getNodeMap.set(newNodeId, newNodeGraph);

                const graphNode: Node = {
                    uuid: this.graphCoreService.generateNodeUuid(),
                    nodeId: newNodeId,
                    name: validName,
                    kind: 'material',
                    category: 'nodegraph',
                    nodeDefId: 'ND_nodegraph',
                    position: { x: 100, y: 100 },
                    inputs: [],
                    outputs: [],
                };

                const inputs = newNodeGraph.getInputs();
                inputs.forEach((input: any) => {
                    graphNode.inputs.push({
                        id: input.getName(),
                        name: input.getName(),
                        type: input.getType(),
                        value: this.getInputValue(input),
                        connected: false,
                        attributes: this.materialXNodeService['getAttributes'](input),
                    });
                });

                const outputs = newNodeGraph.getOutputs();
                outputs.forEach((output: any) => {
                    graphNode.outputs.push({
                        id: output.getName(),
                        name: output.getName(),
                        type: output.getType(),
                        connections: [],
                        attributes: this.materialXNodeService['getAttributes'](output),
                    });
                });

                this.graphSessionService.addNode(graphNode);
            });

            const allImportedNodes = importDoc.getNodes();
            allImportedNodes.forEach((node: any) => {
                const toNodeId = nodeIdMap.get(node.getName());
                if (!toNodeId) {
                    return;
                }

                const inputs = node.getInputs();
                inputs.forEach((input: any) => {
                    // Check if input is connected to a nodegraph output
                    if (input.hasNodeGraphString() && input.hasOutputString()) {
                        const nodeGraphName = input.getNodeGraphString();
                        const outputName = input.getOutputString();

                        const fromNodeGraphId = nodeIdMap.get(nodeGraphName);

                        if (fromNodeGraphId) {
                            const sourceNodeGraph = this.graphSessionService.currentGraph.nodes.get(fromNodeGraphId);
                            const targetNode = this.graphSessionService.currentGraph.nodes.get(toNodeId);

                            if (sourceNodeGraph && targetNode) {
                                const sourceOutput = sourceNodeGraph.outputs.find((o) => o.name === outputName);
                                const targetInput = targetNode.inputs.find((i) => i.name === input.getName());

                                if (sourceOutput && targetInput) {
                                    this.addConnection(fromNodeGraphId, sourceOutput.id, toNodeId, targetInput.id);
                                }
                            }
                        }
                    }
                });
            });

            const allNodes = doc.getNodes();
            allNodes.forEach((node: any) => {
                const toNodeName = node.getName();
                const toNodeId = nodeIdMap.get(node.getName());

                if (!toNodeId) {
                    return;
                }

                const inputs = node.getInputs();
                inputs.forEach((input: any) => {
                    const connectedNodeName = input.getNodeName();

                    if (connectedNodeName) {
                        const fromNodeId = nodeIdMap.get(connectedNodeName);

                        if (fromNodeId) {
                            const sourceNode = this.graphSessionService.currentGraph.nodes.get(fromNodeId);
                            const targetNode = this.graphSessionService.currentGraph.nodes.get(toNodeId);

                            if (sourceNode && targetNode) {
                                let outputName = 'out';
                                if (input.hasOutputString() && input.getOutputString()) {
                                    outputName = input.getOutputString();
                                }

                                const sourceOutput = sourceNode.outputs.find((o) => o.name === outputName);
                                const targetInput = targetNode.inputs.find((i) => i.name === input.getName());

                                if (sourceOutput && targetInput) {
                                    this.addConnection(fromNodeId, sourceOutput.id, toNodeId, targetInput.id);
                                }
                            }
                        }
                    }
                });
            });

            let firstMaterialNodeId: number | null = null;

            for (const [_, newId] of nodeIdMap.entries()) {
                const node = this.materialXNodeService.getNodeMap.get(newId);
                if (node && node.getType() === 'material' && node.getName() !== 'M_Default') {
                    firstMaterialNodeId = newId;
                    break;
                }
            }

            if (firstMaterialNodeId) {
                const currentMesh = this.objectSelectionService.getLastSelectedObject() as THREE.Mesh;
                if (currentMesh) {
                    const [assignName, geomName] =
                        this.materialAssignmentService.createAssignNameAndGeomName(currentMesh);

                    if (assignName && geomName) {
                        this.materialAssignmentService.assignMaterialToGeometry(
                            currentMesh,
                            assignName,
                            geomName,
                            firstMaterialNodeId,
                        );
                    }
                }
            }

            setTimeout(() => {
                const nodes = Array.from(currentGraph.nodes.values());
                this.materialXNodeService.autoArrangeNodes(nodes);
            }, 100);

            importDoc.delete();
        } catch (error) {
            console.error('Failed to import MaterialX:', error);
        }
    }

    private getInputValue(input: any): any {
        const type = input.getType();
        const valueString = input.getValueString();

        if (!valueString) {
            return null;
        }

        switch (type) {
            case 'float':
            case 'integer':
                return parseFloat(valueString);
            case 'boolean':
                return valueString === 'true';
            case 'color3':
            case 'color4':
            case 'vector2':
            case 'vector3':
            case 'vector4':
                return valueString.split(',').map((v: string) => parseFloat(v.trim()));
            default:
                return valueString;
        }
    }

    clearCaches(): void {
        this.materialXNodeService.clearCaches();
        this.shaderIntegrationService.clearCaches();
    }
}
