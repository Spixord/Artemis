// graph-model.service.ts (Refactored)
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import {
  GraphNode,
  NodeConnection,
  NodeGraph,
  NodePosition,
} from '@app/materialx/interfaces/materialx.types';
import { ObjectSelectionService } from '@services/object-selection.service';
import { MaterialXShaderService } from '@app/materialx/services/materialx-shader.service';
import { ViewportShadingService } from '@services/viewport-shading.service';
import * as THREE from 'three';
import { GraphCoreService } from '@app/materialx/services/graph/graph-core.service';
import { ConnectionOperationsService } from '@app/materialx/services/graph/connection-operations.service';
import { MaterialXNodeOperationsService } from '@app/materialx/services/graph/materialx-node-operations.service';
import { MaterialAssignmentService } from '@app/materialx/services/graph/material-assignment.service';
import { ShaderIntegrationService } from '@app/materialx/services/graph/shader-integration.service';
import { MaterialXWasmService } from '@app/materialx/services/materialx-wasm.service';

@Injectable({
  providedIn: 'root',
})
export class GraphModelService {
  private readonly graphCoreService = inject(GraphCoreService);
  private readonly materialXNodeService = inject(
    MaterialXNodeOperationsService,
  );
  private readonly connectionService = inject(ConnectionOperationsService);
  private readonly materialAssignmentService = inject(
    MaterialAssignmentService,
  );
  private readonly shaderIntegrationService = inject(ShaderIntegrationService);
  private readonly materialXShaderService = inject(MaterialXShaderService);
  private readonly objectSelectionService = inject(ObjectSelectionService);
  private readonly materialXWasmService = inject(MaterialXWasmService);
  private readonly viewportShadingService = inject(ViewportShadingService);

  // Graph Core Operations
  public get graph$(): Observable<NodeGraph> {
    return this.graphCoreService.graph$;
  }

  public get currentGraph(): NodeGraph {
    return this.graphCoreService.currentGraph;
  }

  public get currentObjectUuid(): string | null {
    return this.graphCoreService.currentObjectUuid;
  }

  public switchToObjectGraph(objectUuid: string): void {
    this.graphCoreService.switchToObjectGraph(objectUuid);
    this.shaderIntegrationService.invalidateConnectivityCache();
  }

  public clearObjectGraph(): void {
    this.graphCoreService.clearObjectGraph();
  }

  // Node Operations
  addNode(
    nodeDefId: string,
    position: NodePosition,
    name: string,
    category: string,
    type: string,
  ): string {
    return this.materialXNodeService.addNode(
      nodeDefId,
      position,
      name,
      category,
      type,
    );
  }

  removeNode(obj: THREE.Mesh, nodeId: string): void {
    const graph = this.currentGraph;

    // Clear material assignments for this node
    this.materialAssignmentService.clearNodeAssignments(nodeId);

    // Remove all connections to/from this node
    const connectionsToRemove: string[] = [];
    graph.connections.forEach((conn, connId) => {
      if (conn.fromNodeId === nodeId || conn.toNodeId === nodeId) {
        connectionsToRemove.push(connId);
      }
    });

    connectionsToRemove.forEach((connId) => this.removeConnection(obj, connId));

    // Remove the MaterialX node and graph node
    this.materialXNodeService.removeNode(nodeId);

    // Clear caches
    this.shaderIntegrationService.invalidateMaterialNodeCache(nodeId);
    this.shaderIntegrationService.invalidateUniformCache(nodeId);
  }

  updateNodePosition(nodeId: string, position: NodePosition): void {
    this.graphCoreService.updateNodePosition(nodeId, position);
  }

  selectNode(nodeId: string, addToSelection = false): void {
    this.graphCoreService.selectNode(nodeId, addToSelection);
  }

  // Connection Operations
  addConnection(
    obj: THREE.Mesh,
    fromNodeId: string,
    fromOutputId: string,
    toNodeId: string,
    toInputId: string,
  ): string | null {
    const connectionId = this.connectionService.addConnection(
      fromNodeId,
      fromOutputId,
      toNodeId,
      toInputId,
    );

    if (connectionId && obj) {
      // Handle material shader connections
      const graph = this.currentGraph;
      const toNode = graph.nodes.get(toNodeId);
      const toInput = toNode?.inputs.find((i) => i.id === toInputId);

      const nodeMap = this.materialXNodeService.getNodeMap;
      const toMaterialXNode = nodeMap.get(toNodeId);

      if (
        toMaterialXNode &&
        toMaterialXNode.getType() === 'material' &&
        toInput?.name === 'surfaceshader'
      ) {
        const [assignName, geomName] =
          this.materialAssignmentService.createAssignNameAndGeomName(obj);
        this.materialAssignmentService.assignMaterialToGeometry(
          obj,
          assignName,
          geomName,
          toNodeId,
        );
      }
    }

    return connectionId;
  }

  removeConnection(obj: THREE.Mesh, connectionId: string): void {
    const graph = this.currentGraph;
    const connection = graph.connections.get(connectionId);

    if (connection && obj) {
      const nodeMap = this.materialXNodeService.getNodeMap;
      const materialXNode = nodeMap.get(connection.toNodeId);
      const toNode = graph.nodes.get(connection.toNodeId);
      const toInput = toNode?.inputs.find((i) => i.id === connection.toInputId);

      // Special handling for material shader disconnections
      if (materialXNode && materialXNode.getType() === 'material') {
        const assignedGeometry = Array.from(
          this.materialAssignmentService.getMaterialAssignments.entries(),
        ).find(
          ([assignName, materialNodeId]) =>
            materialNodeId === connection.toNodeId,
        );

        if (assignedGeometry) {
          const [assignName, geomName] =
            this.materialAssignmentService.createAssignNameAndGeomName(obj);

          if (toInput && toInput.name === 'surfaceshader') {
            // For surfaceshader disconnection, fall back to default
            this.materialAssignmentService.assignMaterialToGeometry(
              obj,
              assignName,
              geomName,
              'M_Default',
            );
          } else if (
            toInput &&
            (toInput.name === 'displacementshader' ||
              toInput.name === 'backsurfaceshader')
          ) {
            // For other shader types, just update the shader but keep the material
            this.materialXShaderService.updateShaderForGeometry(
              obj,
              this.viewportShadingService.currentMode,
            );
          }
        }
      }
    }

    this.connectionService.removeConnection(connectionId);
  }

  canConnect(
    fromNodeId: string,
    fromOutputId: string,
    toNodeId: string,
    toInputId: string,
  ): boolean {
    return this.connectionService.canConnect(
      fromNodeId,
      fromOutputId,
      toNodeId,
      toInputId,
    );
  }

  // Material Assignment Operations
  public get getMaterialAssignments() {
    return this.materialAssignmentService.getMaterialAssignments;
  }

  assignMaterialToGeometry(
    obj: THREE.Mesh,
    assignName: string,
    geomName: string,
    materialNodeId: string,
  ): void {
    this.materialAssignmentService.assignMaterialToGeometry(
      obj,
      assignName,
      geomName,
      materialNodeId,
    );
  }

  createAssignNameAndGeomName(obj: THREE.Mesh): [string, string] {
    return this.materialAssignmentService.createAssignNameAndGeomName(obj);
  }

  createShaderBallProxy(): any {
    return this.materialAssignmentService.createShaderBallProxy();
  }

  isNodeAssignedToGeometry(nodeId: string): boolean {
    return this.materialAssignmentService.isNodeAssignedToGeometry(nodeId);
  }

  addCustomNodeGraph(nodeGraphName: string, position: NodePosition): string {
    return this.materialXNodeService.addCustomNodeGraph(
      nodeGraphName,
      position,
    );
  }

  public enterSubgraph(nodeId: string): boolean {
    // First enter the subgraph (creates empty structure)
    const success = this.graphCoreService.enterSubgraph(nodeId);

    if (success) {
      // Now populate it with actual internal nodes
      const subgraphData = this.materialXNodeService.getSubgraphNodes(nodeId);
      this.graphCoreService.populateSubgraph(
        subgraphData.nodes,
        subgraphData.connections,
      );
    }

    return success;
  }

  public exitSubgraph(): boolean {
    const subgraphId = this.graphCoreService.currentObjectUuid;

    const success = this.graphCoreService.exitSubgraph();

    if (success && subgraphId && subgraphId.endsWith('_subgraph')) {
      const parentNodeId = subgraphId.replace('_subgraph', '');
      this.materialXNodeService.refreshNodeGraphInterfaces(parentNodeId);
    }

    return success;
  }

  public get isInSubgraph(): boolean {
    return this.graphCoreService.isInSubgraph;
  }

  // Shader Integration Operations
  updateUniformValueDirectly(
    obj: THREE.Mesh,
    nodeId: string,
    inputName: string,
    value: any,
    inputType: string,
  ): void {
    this.shaderIntegrationService.updateUniformValueDirectly(
      obj,
      nodeId,
      inputName,
      value,
      inputType,
    );
  }

  // Utility Methods
  public get getNodeMap() {
    return this.materialXNodeService.getNodeMap;
  }

  public exportMaterialXDocument(exportAll = false): void {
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
      // Get the current object UUID from graph model service
      const currentObjectUuid = this.currentObjectUuid;

      if (!currentObjectUuid) {
        console.error('No current object graph selected');
        return;
      }

      // Check if we're in a subgraph
      const isInSubgraph = currentObjectUuid.endsWith('_subgraph');

      if (isInSubgraph) {
        // Export the subgraph only
        const parentNodeId = currentObjectUuid.replace('_subgraph', '');
        const nodeMap = this.getNodeMap;
        const nodeGraph = nodeMap.get(parentNodeId);

        if (nodeGraph) {
          const exportedNodeGraph = exportDoc.addNodeGraph(nodeGraph.getName());
          exportedNodeGraph.copyContentFrom(nodeGraph);
        }
      } else {
        // Export only nodes belonging to the current object graph
        const currentGraph = this.currentGraph;
        const nodeMap = this.getNodeMap;

        // Copy only nodes that are in the current graph
        currentGraph.nodes.forEach((graphNode) => {
          const materialXNode = nodeMap.get(graphNode.id);
          if (materialXNode) {
            const nodeName = materialXNode.getName();
            const category = materialXNode.getCategory();

            // Handle different node types
            if (materialXNode instanceof mx.Node) {
              const exportedNode = exportDoc.addNode(
                category,
                nodeName,
                materialXNode.getType(),
              );
              exportedNode.copyContentFrom(materialXNode);
            } else if (materialXNode instanceof mx.NodeGraph) {
              const exportedNodeGraph = exportDoc.addNodeGraph(nodeName);
              exportedNodeGraph.copyContentFrom(materialXNode);
            } else if (materialXNode instanceof mx.Input) {
              const exportedInput = exportDoc.addInput(
                nodeName,
                materialXNode.getType(),
              );
              exportedInput.copyContentFrom(materialXNode);
            } else if (materialXNode instanceof mx.Output) {
              const exportedOutput = exportDoc.addOutput(
                nodeName,
                materialXNode.getType(),
              );
              exportedOutput.copyContentFrom(materialXNode);
            }
          }
        });

        // Copy material assignments for this object
        const look = doc.getLook('L_Default');
        if (look) {
          const exportLook = exportDoc.addLook('L_Default');
          const materialAssigns = look.getMaterialAssigns();

          materialAssigns.forEach((assign: any) => {
            const geom = assign.getGeom();
            if (geom && geom.includes(currentObjectUuid)) {
              const exportAssign = exportLook.addMaterialAssign(
                assign.getName(),
              );
              exportAssign.copyContentFrom(assign);
            }
          });
        }
      }
    }
    // Remove directional light if present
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

  public async importMaterialXToCurrentGraph(
    xmlContent: string,
  ): Promise<void> {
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
      // Parse the imported XML
      const importDoc = mx.createDocument();
      await mx.readFromXmlString(importDoc, xmlContent);

      // Clear existing nodes in current graph
      const currentGraph = this.currentGraph;
      const nodesToRemove = Array.from(currentGraph.nodes.keys());

      // Remove all existing nodes
      nodesToRemove.forEach((nodeId) => {
        this.removeNode(
          this.materialAssignmentService.createShaderBallProxy() as THREE.Mesh,
          nodeId,
        );
      });

      // Track node ID mapping (old name -> new ID)
      const nodeIdMap = new Map<string, string>();

      // Import nodes (skip looks)
      const importNodes = importDoc.getNodes();
      importNodes.forEach((node: any) => {
        const nodeName = node.getName();
        const category = node.getCategory();
        const nodeType = node.getType();

        // Create valid name to avoid conflicts
        const validName = doc.createValidChildName(nodeName);

        // Add node to MaterialX document
        const newNode = doc.addNode(category, validName, nodeType);
        newNode.copyContentFrom(node);

        // Generate new graph node ID
        const newNodeId = this.graphCoreService.generateNodeId();
        nodeIdMap.set(nodeName, newNodeId);

        // Add to internal node map
        this.materialXNodeService.getNodeMap.set(newNodeId, newNode);

        // Create graph node
        const graphNode: GraphNode = {
          id: newNodeId,
          name: validName,
          category: nodeType === 'material' ? 'material' : category,
          nodeDefId: `ND_${category}_${nodeType}`,
          position: { x: 100, y: 100 }, // Will be auto-arranged
          inputs: [],
          outputs: [],
        };

        // Populate inputs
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

        // Populate outputs
        const outputs = newNode.getOutputs();
        if (outputs) {
          outputs.forEach((output: any) => {
            graphNode.outputs.push({
              id: output.getName(),
              name: output.getName(),
              type: output.getType(),
              connections: [],
            });
          });
        } else {
          // Default output for nodes without explicit outputs
          graphNode.outputs.push({
            id: 'out',
            name: 'out',
            type: nodeType,
            connections: [],
          });
        }

        this.graphCoreService.addNode(graphNode);
      });

      // Import nodegraphs
      const importNodeGraphs = importDoc.getNodeGraphs();
      importNodeGraphs.forEach((nodeGraph: any) => {
        const ngName = nodeGraph.getName();
        const validName = doc.createValidChildName(ngName);

        const newNodeGraph = doc.addNodeGraph(validName);
        newNodeGraph.copyContentFrom(nodeGraph);

        const newNodeId = this.graphCoreService.generateNodeId();
        nodeIdMap.set(ngName, newNodeId);

        this.materialXNodeService.getNodeMap.set(newNodeId, newNodeGraph);

        const graphNode: GraphNode = {
          id: newNodeId,
          name: validName,
          category: 'nodegraph',
          nodeDefId: 'ND_nodegraph',
          position: { x: 100, y: 100 },
          inputs: [],
          outputs: [],
        };

        // Get nodegraph inputs/outputs
        const inputs = newNodeGraph.getInputs();
        inputs.forEach((input: any) => {
          graphNode.inputs.push({
            id: input.getName(),
            name: input.getName(),
            type: input.getType(),
            value: this.getInputValue(input),
            connected: false,
          });
        });

        const outputs = newNodeGraph.getOutputs();
        outputs.forEach((output: any) => {
          graphNode.outputs.push({
            id: output.getName(),
            name: output.getName(),
            type: output.getType(),
            connections: [],
          });
        });

        this.graphCoreService.addNode(graphNode);
      });

      // Create connections based on MaterialX connections
      const allNodes = doc.getNodes();
      allNodes.forEach((node: any) => {
        const toNodeName = node.getName();
        const toNodeId = nodeIdMap.get(node.getName());

        if (!toNodeId) return;

        const inputs = node.getInputs();
        inputs.forEach((input: any) => {
          const connectedNodeName = input.getNodeName();
          const connectedOutputName = input.getOutputString() || 'out';

          if (connectedNodeName) {
            const fromNodeId = nodeIdMap.get(connectedNodeName);

            if (fromNodeId) {
              this.addConnection(
                this.materialAssignmentService.createShaderBallProxy() as THREE.Mesh,
                fromNodeId,
                connectedOutputName,
                toNodeId,
                input.getName(),
              );
            }
          }
        });
      });

      // Import material assignments - assign first material to current object
      const importLook = importDoc.getLook('L_Default');
      if (importLook && currentObjectUuid !== 'shaderball_default') {
        // Find the first imported material node (skip M_Default)
        let firstMaterialNodeId: string | null = null;

        for (const [_, newId] of nodeIdMap.entries()) {
          const node = this.materialXNodeService.getNodeMap.get(newId);
          if (
            node &&
            node.getType() === 'material' &&
            node.getName() !== 'M_Default'
          ) {
            firstMaterialNodeId = newId;
            break;
          }
        }

        // Assign to the currently selected object
        if (firstMaterialNodeId) {
          const selectedObjects =
            this.objectSelectionService.getSelectedObjects();
          if (selectedObjects.length > 0) {
            const currentMesh = selectedObjects[0] as THREE.Mesh;
            const [assignName, geomName] =
              this.materialAssignmentService.createAssignNameAndGeomName(
                currentMesh,
              );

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
      }

      // Auto-arrange nodes after import
      setTimeout(() => {
        const nodes = Array.from(currentGraph.nodes.values());
        this.materialXNodeService.autoArrangeNodes(nodes);
      }, 100);

      importDoc.delete();

      console.log('Import successful');
    } catch (error) {
      console.error('Failed to import MaterialX:', error);
    }
  }

  private getInputValue(input: any): any {
    const type = input.getType();
    const valueString = input.getValueString();

    if (!valueString) return null;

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
