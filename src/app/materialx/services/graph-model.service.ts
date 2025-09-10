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
import { SceneFacadeService } from '@services/scene-facade.service';
import { MaterialXShaderService } from '@app/materialx/services/materialx-shader.service';

@Injectable({
  providedIn: 'root',
})
export class GraphModelService {
  private graphSubject = new BehaviorSubject<NodeGraph>({
    id: 'main',
    name: 'Main Graph',
    nodes: new Map(),
    connections: new Map(),
    selectedNodes: new Set(),
    selectedConnections: new Set(),
  });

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
  private readonly sceneFacadeService = inject(SceneFacadeService);
  private readonly materialXShaderService = inject(MaterialXShaderService);

  constructor() {
    this.initializeMaterialXDocument();
  }

  public get getMaterialAssignments() {
    return this.materialAssignments;
  }

  private initializeMaterialXDocument(): void {
    this.materialXDoc = this.materialXWasmService.getDocument;
    this.materialXDoc.setColorSpace('lin_rec709');

    const geoName = 'mesh_01';
    let testGeometry = new THREE.BoxGeometry(2, 2, 2);
    // let testGeometry = new THREE.SphereGeometry(1, 64, 64);

    this.materialXShaderService.rawShaderMaterial$.subscribe({
      next: (rawShaderMaterial: THREE.RawShaderMaterial | null) => {
        const material =
          rawShaderMaterial ||
          this.materialXShaderService.getDefaultMaterial(geoName) ||
          new THREE.MeshBasicMaterial({ color: 0xff0000 });

        let mesh = this.sceneFacadeService.scene.getObjectByName(
          geoName,
        ) as THREE.Mesh;

        if (mesh) {
          mesh.material = material;
        } else {
          mesh = new THREE.Mesh(testGeometry, material);
          (mesh as any).isUserModel = true;
          mesh.name = geoName;
          this.sceneFacadeService.scene.add(mesh);
        }

        this.sceneFacadeService.render();
      },
    });
  }

  get currentGraph(): NodeGraph {
    return this.graphSubject.value;
  }

  // Modified addNode to create MaterialX node immediately
  addNode(nodeDefId: string, position: NodePosition, name?: string): string {
    const graph = this.currentGraph;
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
        this.materialAssignments.forEach((assignedMaterialId, geometryName) => {
          if (assignedMaterialId === nodeId) {
            assignmentsToRemove.push(geometryName);
          }
        });

        // Clear those assignments
        assignmentsToRemove.forEach((geometryName) => {
          this.clearMaterialAssignment(geometryName);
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
      // Find any geometry that was previously assigned to this material
      const geometryUsingDefault = Array.from(
        this.materialAssignments.entries(),
      ).find(
        ([geometryName, assignedMaterialId]) =>
          assignedMaterialId === 'M_Default',
      );

      // If we find geometry using default, reassign it to this material
      if (geometryUsingDefault) {
        this.assignMaterialToGeometry(geometryUsingDefault[0], toNodeId);
      } else {
        // If no geometry is using default, check if any geometry should use this material
        // This handles the case where the material was temporarily unassigned
        const defaultGeometry = 'mesh_01'; // Or get from scene
        this.assignMaterialToGeometry(defaultGeometry, toNodeId);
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
        // Find any geometry assignments using this material
        const assignedGeometry = Array.from(
          this.materialAssignments.entries(),
        ).find(([_, materialNodeId]) => materialNodeId === connection.toNodeId);

        if (assignedGeometry) {
          // Check which shader input was disconnected
          if (toInput && toInput.name === 'surfaceshader') {
            // For surfaceshader disconnection, fall back to default
            this.assignMaterialToGeometry(assignedGeometry[0], 'M_Default');
          } else if (
            toInput &&
            (toInput.name === 'displacementshader' ||
              toInput.name === 'backsurfaceshader')
          ) {
            // For other shader types, just clear that specific shader but keep the material
            // The material remains valid with just the remaining connected shaders
            this.materialXShaderService.updateShaderForGeometry(
              assignedGeometry[0],
            );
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
    // Skip ignored uniforms
    if (this.shouldIgnoreUniform(inputName)) {
      return;
    }

    const materialNodes = this.getMaterialNodes();

    for (const materialNode of materialNodes) {
      const assignedGeometry = Array.from(
        this.materialAssignments.entries(),
      ).find(
        ([_, assignedMaterialId]) => assignedMaterialId === materialNode.id,
      );

      if (
        assignedGeometry &&
        this.isNodeConnectedToMaterial(nodeId, materialNode.id)
      ) {
        const mesh = this.sceneFacadeService.scene.getObjectByName(
          assignedGeometry[0],
        ) as THREE.Mesh;

        if (mesh && mesh.material && (mesh.material as any).uniforms) {
          const material = mesh.material as THREE.RawShaderMaterial;

          const uniformName = this.getUniformNameForInput(nodeId, inputName);
          const uniform =
            material.uniforms[uniformName] ?? material.uniforms[inputName];

          if (uniform) {
            this.updateMaterialUniform(uniform, value, type);
            this.sceneFacadeService.render();
            break;
          }
        }
      }
    }
  }

  private getUniformNameForInput(nodeId: string, inputName: string): string {
    const materialXNode = this.nodeMap.get(nodeId);
    const nodeName = materialXNode.getName();
    return `${nodeName}_${inputName}`;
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
  assignMaterialToGeometry(geometryName: string, materialNodeId: string): void {
    const materialXNode = this.nodeMap.get(materialNodeId);
    if (
      (!materialXNode || materialXNode.getType() !== 'material') &&
      materialNodeId !== 'M_Default'
    )
      return;

    // Update MaterialX document
    const doc = this.materialXWasmService.getDocument;
    const look = doc.getLook('L_Default');
    const assign = look.getMaterialAssign(geometryName);

    // Store assignment
    this.materialAssignments.set(geometryName, materialNodeId);

    if (materialNodeId === 'M_Default') {
      assign.setMaterial(materialNodeId);
      this.materialXShaderService.updateShaderForGeometry(geometryName);
      return;
    } else {
      assign.setMaterial(materialXNode.getName());
    }

    // Update shader
    this.materialXShaderService.updateShaderForGeometry(geometryName);
  }

  clearMaterialAssignment(geometryName: string): void {
    // Remove from MaterialX document - reset to default
    const doc = this.materialXWasmService.getDocument;
    const look = doc.getLook('L_Default');
    const assign = look.getMaterialAssign(geometryName);

    // Clear the material assignment (sets it back to default)
    assign.setMaterial('M_Default');
    const material = assign.getReferencedMaterial();
    // Remove from our tracking
    this.materialAssignments.delete(geometryName);
    if (material) {
      const shaderInput = material.getInput('surfaceshader');
      const shaderElem = shaderInput?.getConnectedNode();

      if (shaderElem && doc.validate()) {
        this.materialXShaderService.setRawShaderMaterial(shaderElem);
      }
    }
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
}
