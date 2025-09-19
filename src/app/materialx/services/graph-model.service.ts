import { inject, Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import {
  GraphNode,
  NodeConnection,
  NodeGraph,
  NodeInput,
  NodeOutput,
  NodePosition,
} from '@app/materialx/interfaces/materialx.types';
import { NodePaletteService } from '@app/materialx/services/node-palette.service';
import { MaterialXWasmService } from '@app/materialx/services/materialx-wasm.service';
import * as THREE from 'three';
import { MaterialXShaderService } from '@app/materialx/services/materialx-shader.service';
import { ObjectSelectionService } from '@services/object-selection.service';
import { SceneCoreService } from '@services/scene-core.service';
import { ViewportShadingService } from '@services/viewport-shading.service';

@Injectable({
  providedIn: 'root',
})
export class GraphModelService {
  private objectCache = new Map<string, THREE.Object3D>();
  private materialNodeCache = new Set<string>();
  private uniformLocationCache = new Map<string, string>();
  private graphsMap = new Map<string, NodeGraph>();
  private currentObjectUuid: string | null = null;
  private graphSubject = new BehaviorSubject<NodeGraph>(
    this.createEmptyGraph(),
  );

  private materialXDoc: any = null;
  private nodeMap = new Map<string, any>();
  private materialAssignments = new Map<string, string>();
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

  public graph$ = this.graphSubject.asObservable();
  private readonly materialXWasmService = inject(MaterialXWasmService);
  private readonly nodePaletteService = inject(NodePaletteService);
  private readonly sceneCoreService = inject(SceneCoreService);
  private readonly materialXShaderService = inject(MaterialXShaderService);
  private readonly objectSelectionService = inject(ObjectSelectionService);
  private readonly viewportShadingService = inject(ViewportShadingService);

  constructor() {
    this.initializeMaterialXDocument();
  }

  public get getMaterialAssignments() {
    return this.materialAssignments;
  }

  private initializeMaterialXDocument(): void {
    this.materialXDoc = this.materialXWasmService.getDocument;
    this.materialXDoc.setColorSpace('lin_rec709');
  }

  get currentGraph(): NodeGraph {
    return this.graphSubject.value;
  }

  private createEmptyGraph(): NodeGraph {
    return {
      id: 'empty',
      name: 'No Object Selected',
      nodes: new Map(),
      connections: new Map(),
      selectedNodes: new Set(),
      selectedConnections: new Set(),
    };
  }

  public switchToObjectGraph(objectUuid: string): void {
    // Save current graph state if there was one
    if (this.currentObjectUuid) {
      this.graphsMap.set(this.currentObjectUuid, this.graphSubject.value);
    } else if (this.currentObjectUuid === null) {
      // Handle the case where user created nodes without selecting an object first
      const currentGraph = this.graphSubject.value;
      if (currentGraph.id === 'empty' && currentGraph.nodes.size > 0) {
        // Transfer the nodes from empty graph to the first selected object
        this.graphsMap.set(objectUuid, {
          id: objectUuid,
          name: `Material Graph - ${objectUuid.substring(0, 8)}`,
          nodes: currentGraph.nodes,
          connections: currentGraph.connections,
          selectedNodes: currentGraph.selectedNodes,
          selectedConnections: currentGraph.selectedConnections,
        });
        this.currentObjectUuid = objectUuid;
        const objectGraph = this.graphsMap.get(objectUuid)!;
        this.graphSubject.next(objectGraph);
        return;
      }
    }

    this.currentObjectUuid = objectUuid;

    // Load existing graph or show empty state for this object
    const objectGraph = this.graphsMap.get(objectUuid) || {
      id: objectUuid,
      name: `Material Graph - ${objectUuid.substring(0, 8)}`,
      nodes: new Map(),
      connections: new Map(),
      selectedNodes: new Set(),
      selectedConnections: new Set(),
    };

    if (this.currentObjectUuid) {
      this.invalidateObjectCache(this.currentObjectUuid);
    }
    this.graphSubject.next(objectGraph);
  }

  public clearObjectGraph(): void {
    this.currentObjectUuid = null;
    this.graphSubject.next(this.createEmptyGraph());
  }

  public get getCurrentObjectUuid(): string | null {
    return this.currentObjectUuid;
  }

  // Modified addNode to create MaterialX node immediately
  addNode(nodeDefId: string, position: NodePosition, name?: string): string {
    const graph = this.currentGraph;

    if (this.currentObjectUuid && !this.graphsMap.has(this.currentObjectUuid)) {
      this.graphsMap.set(this.currentObjectUuid, graph);
    }

    const nodeId = this.generateId();
    const nodeName = `${name}_${nodeId}` || `Node_${nodeId}`;

    // Create MaterialX node first
    const nodeDef = this.materialXDoc.getNodeDef(nodeDefId);
    // this.logGraph(this.materialXWasmService.module, nodeDef);
    if (!nodeDef) {
      console.error(`NodeDef not found: ${nodeDefId}`);
      return '';
    }

    const materialXNode = this.materialXDoc.addNodeInstance(
      nodeDef,
      this.materialXDoc.createValidChildName(nodeName),
    );

    this.nodeMap.set(nodeId, materialXNode);

    // Extract inputs and outputs from MaterialX node
    const inputs = this.extractInputsFromMaterialXNode(nodeDef, materialXNode);
    const outputs = this.extractOutputsFromMaterialXNode(
      nodeDef,
      materialXNode,
    );

    const node: GraphNode = {
      id: nodeId,
      name: nodeName,
      category: this.nodePaletteService.getCategoryFromNodeDef(nodeDefId),
      nodeDefId,
      position,
      inputs,
      outputs,
      collapsed: false,
    };

    graph.nodes.set(nodeId, node);
    this.graphSubject.next(graph);
    return nodeId;
  }

  // Modified removeNode to remove from MaterialX document
  removeNode(nodeId: string): void {
    const graph = this.currentGraph;
    const node = graph.nodes.get(nodeId);

    // If removing a material node, clear any assignments to it
    if (node) {
      const materialXNode = this.nodeMap.get(nodeId);
      if (materialXNode?.getType() === 'material') {
        // Find and clear any assignments using this material
        const assignmentsToRemove: string[] = [];
        this.materialAssignments.forEach((assignedMaterialId, assignName) => {
          if (assignedMaterialId === nodeId) {
            assignmentsToRemove.push(assignName);
          }
        });

        // Clear those assignments
        assignmentsToRemove.forEach((assignName) => {
          this.clearMaterialAssignment(assignName);
        });
      }
    }

    // ... rest of existing removeNode logic
    const materialXNode = this.nodeMap.get(nodeId);
    if (materialXNode) {
      this.materialXDoc.removeChild(materialXNode.getName());
      this.nodeMap.delete(nodeId);
    }

    // Remove all connections to/from this node
    const connectionsToRemove: string[] = [];
    graph.connections.forEach((conn, connId) => {
      if (conn.fromNodeId === nodeId || conn.toNodeId === nodeId) {
        connectionsToRemove.push(connId);
      }
    });

    connectionsToRemove.forEach((connId) => this.removeConnection(connId));

    // Remove the node
    graph.nodes.delete(nodeId);
    graph.selectedNodes.delete(nodeId);
    this.invalidateMaterialNodeCache(nodeId);
    this.invalidateUniformCache(nodeId);
    this.graphSubject.next(graph);
  }

  // Modified addConnection to create MaterialX connection
  addConnection(
    fromNodeId: string,
    fromOutputId: string,
    toNodeId: string,
    toInputId: string,
  ): string | null {
    if (!this.canConnect(fromNodeId, fromOutputId, toNodeId, toInputId)) {
      return null;
    }

    const graph = this.currentGraph;
    const connectionId = this.generateId();

    const fromNode = graph.nodes.get(fromNodeId);
    const toNode = graph.nodes.get(toNodeId);

    if (!fromNode || !toNode) return null;

    const fromOutput = fromNode.outputs.find((o) => o.id === fromOutputId);
    const toInput = toNode.inputs.find((i) => i.id === toInputId);

    if (!fromOutput || !toInput) return null;

    // Remove existing connection to the input
    const existingConnection = Array.from(graph.connections.values()).find(
      (conn) => conn.toNodeId === toNodeId && conn.toInputId === toInputId,
    );

    if (existingConnection) {
      this.removeConnection(existingConnection.id);
    }

    // Create MaterialX connection
    const fromMaterialXNode = this.nodeMap.get(fromNodeId);
    const toMaterialXNode = this.nodeMap.get(toNodeId);

    if (fromMaterialXNode && toMaterialXNode) {
      try {
        toMaterialXNode.setConnectedNode(toInput.name, fromMaterialXNode);
      } catch (error) {
        console.error('Failed to create MaterialX connection:', error);
        return null;
      }
    }

    if (
      toMaterialXNode &&
      toMaterialXNode.getType() === 'material' &&
      toInput.name === 'surfaceshader'
    ) {
      const currentUuid = this.getCurrentObjectUuid;
      if (currentUuid) {
        const [assignName, geomName] = this.createAssignNameAndGeomName();

        // Assign this material to the currently selected geometry
        this.assignMaterialToGeometry(assignName, geomName, toNodeId);
      }
    }

    const connection: NodeConnection = {
      id: connectionId,
      fromNodeId,
      fromOutputId,
      toNodeId,
      toInputId,
      type: fromOutput.type,
    };

    graph.connections.set(connectionId, connection);

    // Update node states
    fromOutput.connections.push(toInputId);
    toInput.connected = true;
    toInput.connectionId = connectionId;

    this.graphSubject.next(graph);
    return connectionId;
  }

  // Modified removeConnection to remove from MaterialX
  removeConnection(connectionId: string): void {
    const graph = this.currentGraph;
    const connection = graph.connections.get(connectionId);

    if (!connection) return;

    const fromNode = graph.nodes.get(connection.fromNodeId);
    const toNode = graph.nodes.get(connection.toNodeId);

    if (fromNode && toNode) {
      // Remove MaterialX connection
      const toMaterialXNode = this.nodeMap.get(connection.toNodeId);
      const toInput = toNode.inputs.find((i) => i.id === connection.toInputId);

      if (toMaterialXNode && toInput) {
        try {
          // Store the current UI value before disconnecting
          const currentUIValue = toInput.value;

          // Remove the connection
          toMaterialXNode.removeInput(toInput.name);

          // Re-add the input but set it to the last UI value, not default
          const nodeDef = this.materialXDoc.getNodeDef(toNode.nodeDefId);
          if (nodeDef) {
            toMaterialXNode.addInputFromNodeDef(toInput.name);

            // Restore the last manually-set value
            if (currentUIValue !== undefined && currentUIValue !== null) {
              this.setValue(
                toMaterialXNode,
                toInput.type,
                toInput.name,
                'input',
                currentUIValue,
                null,
              );
            }
          }
        } catch (error) {
          console.error('Failed to remove MaterialX connection:', error);
        }
      }

      // Special handling for material shader disconnections
      const materialXNode = this.nodeMap.get(connection.toNodeId);
      if (materialXNode && materialXNode.getType() === 'material') {
        const currentUuid = this.getCurrentObjectUuid;
        if (currentUuid) {
          const assignedGeometry = Array.from(
            this.materialAssignments.entries(),
          ).find(
            ([assignName, materialNodeId]) =>
              materialNodeId === connection.toNodeId,
          );

          if (assignedGeometry) {
            const [assignName, geomName] = this.createAssignNameAndGeomName();

            // Check which shader input was disconnected
            if (toInput && toInput.name === 'surfaceshader') {
              // For surfaceshader disconnection, fall back to default
              this.assignMaterialToGeometry(assignName, geomName, 'M_Default');
            } else if (
              toInput &&
              (toInput.name === 'displacementshader' ||
                toInput.name === 'backsurfaceshader')
            ) {
              // For other shader types, just update the shader but keep the material
              this.materialXShaderService.updateShaderForGeometry(
                assignName,
                currentUuid,
                this.viewportShadingService.currentMode,
              );
            }
          }
        }
      }

      const fromOutput = fromNode.outputs.find(
        (o) => o.id === connection.fromOutputId,
      );

      if (fromOutput) {
        fromOutput.connections = fromOutput.connections.filter(
          (id) => id !== connection.toInputId,
        );
      }

      if (toInput) {
        toInput.connected = false;
        delete toInput.connectionId;
      }
    }

    graph.connections.delete(connectionId);
    this.graphSubject.next(graph);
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
    materialXNode?: any, // Only needed for output mode
  ): void {
    const safeValue =
      mode === 'input' ? (value ?? this.TYPE_DEFAULTS[type]) : value;

    // For output mode, create the output first
    const actualTarget =
      mode === 'output' ? materialXNode.addOutput(name, type) : target;

    const inputHandlers: Record<string, (val: any) => void> = {
      integer: (v) => actualTarget.setInputValueInteger(name, v),
      float: (v) => actualTarget.setInputValueFloat(name, v),
      boolean: (v) => actualTarget.setInputValueBoolean(name, v),
      vector2: (v) =>
        actualTarget.setInputValueVector2(
          name,
          this.createVectorOrMatrix(type, v),
        ),
      vector3: (v) =>
        actualTarget.setInputValueVector3(
          name,
          this.createVectorOrMatrix(type, v),
        ),
      vector4: (v) =>
        actualTarget.setInputValueVector4(
          name,
          this.createVectorOrMatrix(type, v),
        ),
      color3: (v) =>
        actualTarget.setInputValueColor3(
          name,
          this.createVectorOrMatrix(type, v),
        ),
      color4: (v) =>
        actualTarget.setInputValueColor4(
          name,
          this.createVectorOrMatrix(type, v),
        ),
      matrix33: (v) =>
        actualTarget.setInputValueMatrix33(
          name,
          this.createVectorOrMatrix(type, v),
        ),
      matrix44: (v) =>
        actualTarget.setInputValueMatrix44(
          name,
          this.createVectorOrMatrix(type, v),
        ),
      filename: (v) => actualTarget.setInputValueString(name, v, type),
      string: (v) => actualTarget.setInputValueString(name, v, type),
    };

    const outputHandlers: Record<string, (val: any) => void> = {
      integer: (v) => actualTarget.setValueInteger(v, type),
      float: (v) => actualTarget.setValueFloat(v, type),
      boolean: (v) => actualTarget.setValueBoolean(v, type),
      vector2: (v) =>
        actualTarget.setValueVector2(this.createVectorOrMatrix(type, v), type),
      vector3: (v) =>
        actualTarget.setValueVector3(this.createVectorOrMatrix(type, v), type),
      vector4: (v) =>
        actualTarget.setValueVector4(this.createVectorOrMatrix(type, v), type),
      color3: (v) =>
        actualTarget.setValueColor3(this.createVectorOrMatrix(type, v), type),
      color4: (v) =>
        actualTarget.setValueColor4(this.createVectorOrMatrix(type, v), type),
      matrix33: (v) =>
        actualTarget.setValueMatrix33(this.createVectorOrMatrix(type, v), type),
      matrix44: (v) =>
        actualTarget.setValueMatrix44(this.createVectorOrMatrix(type, v), type),
      filename: (v) => actualTarget.setAttribute('value', v),
      string: (v) => actualTarget.setValueString(v),
    };

    const handlers = mode === 'input' ? inputHandlers : outputHandlers;

    if (handlers[type]) {
      handlers[type](safeValue);
    } else {
      const fallbackValue = safeValue ?? '';
      if (mode === 'input') {
        actualTarget.setInputValueString(name, fallbackValue, type);
      } else {
        actualTarget.setAttribute('value', fallbackValue);
      }
    }
  }

  // Helper methods
  private extractInputsFromMaterialXNode(
    nodeDef: any,
    materialXNode: any,
  ): NodeInput[] {
    const inputs: NodeInput[] = [];
    const nodeInputs = nodeDef.getInputs() as any[];

    nodeInputs.forEach((input: any) => {
      materialXNode.addInputFromNodeDef(input.getName());
      if (input.getValue() === null) {
        this.setValue(
          materialXNode,
          input.getType(),
          input.getName(),
          'input',
          null,
          null,
        );
      }
      inputs.push({
        id: this.generateId(),
        name: input.getName(),
        type: input.getType(),
        value: this.getNodeValue(input),
        connected: !!input.getConnectedNode(),
      });
    });

    return inputs;
  }

  private extractOutputsFromMaterialXNode(
    nodeDef: any,
    materialXNode: any,
  ): NodeOutput[] {
    const outputs: NodeOutput[] = [];
    const nodeOutputs = nodeDef.getOutputs() as any[];

    nodeOutputs.forEach((output: any) => {
      if (output.getValue() !== null) {
        this.setValue(
          null,
          output.getType(),
          output.getName(),
          'output',
          this.getNodeValue(output),
          materialXNode,
        );
        materialXNode.getOutput(output.getName());
      } else {
        materialXNode.addOutput(output.getName(), output.getType());
      }

      outputs.push({
        id: this.generateId(),
        name: output.getName(),
        type: output.getType(),
        connections: [],
      });
    });

    return outputs;
  }

  private getNodeValue(materialXNode: any): any {
    if (!materialXNode.hasValue()) return undefined;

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

  updateNodePosition(nodeId: string, position: NodePosition): void {
    const graph = this.currentGraph;
    const node = graph.nodes.get(nodeId);
    if (node) {
      node.position = position;
      this.graphSubject.next(graph);
    }
  }

  // Selection operations
  selectNode(nodeId: string, addToSelection = false): void {
    const graph = this.currentGraph;
    if (!addToSelection) {
      graph.selectedNodes.clear();
      graph.selectedConnections.clear();
    }
    graph.selectedNodes.add(nodeId);
    this.graphSubject.next(graph);
  }

  // Validation
  public canConnect(
    fromNodeId: string,
    fromOutputId: string,
    toNodeId: string,
    toInputId: string,
  ): boolean {
    // Prevent self-connection
    if (fromNodeId === toNodeId) return false;

    const graph = this.currentGraph;
    const fromNode = graph.nodes.get(fromNodeId);
    const toNode = graph.nodes.get(toNodeId);

    if (!fromNode || !toNode) return false;

    const fromOutput = fromNode.outputs.find((o) => o.id === fromOutputId);
    const toInput = toNode.inputs.find((i) => i.id === toInputId);

    if (!fromOutput || !toInput) return false;

    // Type compatibility check (simplified for MVP)
    if (
      fromOutput.type !== toInput.type &&
      !this.isTypeCompatible(fromOutput.type, toInput.type)
    ) {
      return false;
    }

    // Check for circular dependencies
    return !this.wouldCreateCycle(fromNodeId, toNodeId);
  }

  private isTypeCompatible(fromType: string, toType: string): boolean {
    // Basic type compatibility rules
    const compatibilityMap: Record<string, string[]> = {
      float: ['color3', 'vector3'],
      color3: ['vector3'],
      vector3: ['color3'],
    };

    return compatibilityMap[fromType]?.includes(toType) || false;
  }

  private wouldCreateCycle(fromNodeId: string, toNodeId: string): boolean {
    // Simple cycle detection - traverse from toNode to see if we reach fromNode
    const visited = new Set<string>();
    const queue = [toNodeId];

    while (queue.length > 0) {
      const currentNodeId = queue.shift()!;

      if (currentNodeId === fromNodeId) return true;
      if (visited.has(currentNodeId)) continue;

      visited.add(currentNodeId);

      // Add all nodes that this node outputs to
      const graph = this.currentGraph;
      graph.connections.forEach((conn) => {
        if (conn.fromNodeId === currentNodeId) {
          queue.push(conn.toNodeId);
        }
      });
    }

    return false;
  }

  private generateId(): string {
    return crypto.randomUUID().replace(/-/g, '_');
  }

  updateUniformValueDirectly(
    nodeId: string,
    inputName: string,
    value: any,
    type: string,
  ): void {
    // Update the MaterialX document first
    this.updateNodeInputValue(nodeId, inputName, value, type);

    // Update the graph node's input value for UI display
    const graph = this.currentGraph;
    const node = graph.nodes.get(nodeId);
    if (node) {
      const input = node.inputs.find((inp) => inp.name === inputName);
      if (input) {
        input.value = value;
        this.graphSubject.next(graph);
      }
    }

    // Check if this node is part of a material chain and update uniforms directly
    this.updateUniformsDirectlyIfConnectedToMaterial(
      nodeId,
      inputName,
      value,
      type,
    );
  }

  private shouldIgnoreUniform(uniformName: string): boolean {
    const ignoreList = [
      'u_envRadianceMips',
      'u_envRadianceSamples',
      'u_alphaThreshold',
    ];

    return ignoreList.includes(uniformName);
  }

  private updateUniformsDirectlyIfConnectedToMaterial(
    nodeId: string,
    inputName: string,
    value: any,
    type: string,
  ): void {
    if (this.shouldIgnoreUniform(inputName)) {
      return;
    }

    const currentUuid = this.getCurrentObjectUuid;
    if (!currentUuid) return;

    // Use cached object lookup
    let selectedObject = this.objectCache.get(currentUuid);
    if (!selectedObject) {
      selectedObject = this.sceneCoreService.scene.getObjectByProperty(
        'uuid',
        currentUuid,
      );
      if (selectedObject) {
        this.objectCache.set(currentUuid, selectedObject);
      } else {
        return;
      }
    }

    // Early exit if not a mesh with material
    if (!(selectedObject instanceof THREE.Mesh) || !selectedObject.material) {
      return;
    }

    // Check if this node is connected to any assigned material (cached)
    const connectedMaterialId = this.getConnectedMaterialId(nodeId);
    if (!connectedMaterialId) return;

    // Get material directly
    const material =
      this.viewportShadingService.currentMode === 'material'
        ? (selectedObject.material as THREE.RawShaderMaterial)
        : (selectedObject.userData['MaterialX'] as THREE.RawShaderMaterial);

    if (!material?.uniforms) return;

    // Try cached uniform name first, then fallback
    const cacheKey = `${inputName}_${nodeId}`;
    let uniformName = this.uniformLocationCache.get(cacheKey);

    if (!uniformName) {
      const materialXNode = this.nodeMap.get(nodeId);
      uniformName = materialXNode
        ? `${materialXNode.getName()}_${inputName}`
        : inputName;
      this.uniformLocationCache.set(cacheKey, uniformName);
    }

    const uniform =
      material.uniforms[uniformName] ?? material.uniforms[inputName];

    if (uniform) {
      this.updateMaterialUniform(uniform, value, type);
      this.sceneCoreService.render();
    }
  }

  private getConnectedMaterialId(nodeId: string): string | null {
    // Check cache first
    if (this.materialNodeCache.has(nodeId)) {
      return nodeId;
    }

    // Check if any assigned material uses this node
    for (const [assignName, materialId] of this.materialAssignments) {
      if (
        materialId === nodeId ||
        this.isNodeConnectedToMaterial(nodeId, materialId)
      ) {
        this.materialNodeCache.add(nodeId);
        return materialId;
      }
    }

    return null;
  }

  private invalidateObjectCache(uuid: string): void {
    this.objectCache.delete(uuid);
  }

  private invalidateMaterialNodeCache(nodeId?: string): void {
    if (nodeId) {
      this.materialNodeCache.delete(nodeId);
    } else {
      this.materialNodeCache.clear();
    }
  }

  private invalidateUniformCache(nodeId?: string): void {
    if (nodeId) {
      // Remove all entries for this node
      const keysToDelete = Array.from(this.uniformLocationCache.keys()).filter(
        (key) => key.startsWith(`${nodeId}_`),
      );
      keysToDelete.forEach((key) => this.uniformLocationCache.delete(key));
    } else {
      this.uniformLocationCache.clear();
    }
  }

  private updateMaterialUniform(uniform: any, value: any, type: string): void {
    switch (type) {
      case 'float':
      case 'integer':
      case 'boolean':
        uniform.value = value;
        break;
      case 'vector2':
      case 'vector3':
      case 'vector4':
      case 'color3':
      case 'color4':
        if (Array.isArray(value)) {
          uniform.value = value;
        }
        break;
      default:
        uniform.value = value;
    }
  }

  updateNodeInputValue(
    nodeId: string,
    inputName: string,
    value: any,
    type: string,
  ): void {
    const graph = this.currentGraph;
    const node = graph.nodes.get(nodeId);

    if (!node) return;

    const materialXNode = this.nodeMap.get(nodeId);

    if (materialXNode) {
      const input = materialXNode.getInput(inputName);
      if (input && !input.getConnectedNode()) {
        this.setValue(materialXNode, type, inputName, 'input', value, null);
        // Update graph node input value
        const graphInput = node.inputs.find((inp) => inp.name === inputName);
        if (graphInput) {
          graphInput.value = value;
        }
      }
    }
  }

  logGraph(mx: any, node: any) {
    for (let elem of node.traverseTree()) {
      if (elem instanceof mx.Node) {
        console.log(
          'Node:',
          elem.getName(),
          elem.getCategory(),
          elem.getType(),
        );
      }
      if (elem instanceof mx.Input) {
        let info: any = {
          name: elem.getName(),
          type: elem.getType(),
          value: elem.getValue() || null,
          valueData: elem?.getValue()?.getData() || null,
          valueDataInString: elem.getValueString() || null,
          connectedNode: elem.getConnectedNode()
            ? elem.getConnectedNode().getName()
            : null,
          connectedOutput: elem.hasOutputString()
            ? elem.getOutputString()
            : null,
          interface: elem.getInterfaceName() || null,
        };
        console.log('Input:', info);
      }

      if (elem instanceof mx.Output) {
        let info: any = {
          name: elem.getName(),
          type: elem.getType(),
          value: elem.getValue() || null,
          valueData: elem?.getValue()?.getData() || null,
          valueDataInString: elem.getValueString() || null,
          connectedNode: elem.getConnectedNode()
            ? elem.getConnectedNode().getName()
            : null,
          interface: elem.getInterfaceName() || null,
        };
        console.log('Output:', info);
      }
    }
  }

  public get getNodeMap() {
    return this.nodeMap;
  }

  // Get all material nodes from current graph
  getMaterialNodes(): GraphNode[] {
    return Array.from(this.currentGraph.nodes.values()).filter((node) => {
      const materialXNode = this.nodeMap.get(node.id);
      return materialXNode?.getType() === 'material';
    });
  }

  // Assign material to geometry
  assignMaterialToGeometry(
    assignName: string,
    geomName: string,
    materialNodeId: string,
  ): void {
    const materialXNode = this.nodeMap.get(materialNodeId);
    if (
      (!materialXNode || materialXNode.getType() !== 'material') &&
      materialNodeId !== 'M_Default'
    )
      return;

    const currentUuid = this.currentObjectUuid;
    if (!currentUuid) return;

    // Store assignment
    this.materialAssignments.set(`${assignName}`, materialNodeId);

    if (materialNodeId === 'M_Default') {
      this.materialXShaderService.setAssignMaterial(assignName, geomName);
    } else {
      this.materialXShaderService.setAssignMaterial(
        assignName,
        geomName,
        materialXNode.getName(),
      );
    }

    // Update shader
    this.materialXShaderService.updateShaderForGeometry(
      assignName,
      currentUuid,
      this.viewportShadingService.currentMode,
    );
  }

  clearMaterialAssignment(assignName: string): void {
    this.materialXShaderService.removeMaterialAssign(assignName);
    this.materialAssignments.delete(assignName);
  }

  private isNodeConnectedToMaterial(
    nodeId: string,
    materialNodeId: string,
  ): boolean {
    const graph = this.currentGraph;
    const visited = new Set<string>();
    const queue = [nodeId];

    while (queue.length > 0) {
      const currentNodeId = queue.shift()!;

      if (currentNodeId === materialNodeId) return true;
      if (visited.has(currentNodeId)) continue;

      visited.add(currentNodeId);

      // Find all nodes this node connects to (as output)
      graph.connections.forEach((conn) => {
        if (conn.fromNodeId === currentNodeId) {
          queue.push(conn.toNodeId);
        }
      });
    }

    return false;
  }

  getMaterialRequiredAttributes() {
    const uuid = this.currentObjectUuid;
    if (!uuid) return [];
    const [groupName, meshName] =
      this.objectSelectionService.getMaterialRequiredAttributes(uuid);
    return [groupName, meshName];
  }
  createAssignNameAndGeomName() {
    const uuid = this.currentObjectUuid;
    if (!uuid) return [];
    const [groupName, meshName] = this.getMaterialRequiredAttributes();
    if (!groupName || !meshName) return [];

    const assignName = this.materialXShaderService.makeAssignName(
      meshName,
      uuid,
    );

    const geomName = this.materialXShaderService.makeGeomName(
      groupName,
      meshName,
      uuid,
    );

    return [assignName, geomName];
  }
}
