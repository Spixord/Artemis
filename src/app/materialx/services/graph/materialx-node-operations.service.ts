// materialx-node-operations.service.ts
import { inject, Injectable } from '@angular/core';
import {
  GraphNode,
  NodeConnection,
  NodeInput,
  NodeOutput,
  NodePosition,
  SubgraphData,
} from '@app/materialx/interfaces/materialx.types';
import { MaterialXWasmService } from '@app/materialx/services/materialx-wasm.service';
import { GraphCoreService } from './graph-core.service';

@Injectable({
  providedIn: 'root',
})
export class MaterialXNodeOperationsService {
  private readonly graphCoreService = inject(GraphCoreService);
  private readonly materialXWasmService = inject(MaterialXWasmService);
  private materialXDoc: any = null;
  private nodeMap = new Map<string, any>();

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

  constructor() {
    this.initializeMaterialXDocument();
  }

  private initializeMaterialXDocument(): void {
    this.materialXDoc = this.materialXWasmService.getDocument;
    this.materialXDoc.setColorSpace('lin_rec709');
  }

  public get getNodeMap() {
    return this.nodeMap;
  }

  private addNodeGraphInstance(
    nodeGraph: any,
    nodeId: string,
    nodeName: string,
    position: NodePosition,
  ): string {
    // Create a new nodegraph instance in the document
    const instanceName = this.materialXDoc.createValidChildName(nodeName);
    const nodeGraphInstance = this.materialXDoc.addNodeGraph(instanceName);
    if (nodeGraph.hasNodeDefString()) {
      nodeGraphInstance.setNodeDefString(nodeGraph.getNodeDefString());
    }

    // Copy all nodes from the original nodegraph
    const originalNodes = nodeGraph.getNodes();
    const nodeMapping = new Map<string, any>();

    // First pass: create all internal nodes with correct types
    originalNodes.forEach((originalNode: any) => {
      const newNodeName = this.materialXDoc.createValidChildName(
        originalNode.getName(),
      );
      const newNode = nodeGraphInstance.addNode(
        originalNode.getCategory(),
        newNodeName,
        originalNode.getType(),
      );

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

    // Second pass: fix internal node connections using setConnectedNode
    originalNodes.forEach((originalNode: any) => {
      const newNode = nodeMapping.get(originalNode.getName());
      if (!newNode) return;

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

    // Copy interface inputs from original nodegraph
    const interfaceInputs = nodeGraph.getInputs();
    interfaceInputs.forEach((originalInput: any) => {
      const newInterfaceInput = nodeGraphInstance.addInput(
        originalInput.getName(),
        originalInput.getType(),
      );

      // Copy all attributes
      const attributeNames = originalInput.getAttributeNames();
      attributeNames.forEach((attrName: string) => {
        if (!['name', 'type'].includes(attrName)) {
          newInterfaceInput.setAttribute(
            attrName,
            originalInput.getAttribute(attrName),
          );
        }
      });

      // Copy default value if present
      if (originalInput.hasValue()) {
        newInterfaceInput.copyContentFrom(originalInput);
      }
    });

    // Copy interface outputs from original nodegraph
    const interfaceOutputs = nodeGraph.getOutputs();
    interfaceOutputs.forEach((originalOutput: any) => {
      const newInterfaceOutput = nodeGraphInstance.addOutput(
        originalOutput.getName(),
        originalOutput.getType(),
      );

      // Connect to internal node if specified using setConnectedNode
      if (originalOutput.hasNodeName()) {
        const sourceNode = nodeMapping.get(originalOutput.getNodeName());
        if (sourceNode) {
          if (originalOutput.hasOutputString()) {
            newInterfaceOutput.setConnectedNode(
              sourceNode,
              originalOutput.getOutputString(),
            );
          } else {
            newInterfaceOutput.setConnectedNode(sourceNode);
          }
        }
      }
    });

    // Discover interface inputs by scanning internal nodes for interfacename attributes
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

    // Create frontend representation with discovered interface inputs
    const inputs: NodeInput[] = [];

    discoveredInterfaceInputs.forEach((type, inputName) => {
      // Check if this input already exists in the nodegraph
      const existingInput = nodeGraphInstance.getInput(inputName);

      inputs.push({
        id: this.graphCoreService.generateNodeId(),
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

    // Store reference to the nodegraph instance
    this.nodeMap.set(nodeId, nodeGraphInstance);

    const node: GraphNode = {
      id: nodeId,
      name: nodeName,
      category: 'nodegraph',
      nodeDefId: nodeGraph.getName(),
      position,
      inputs,
      outputs,
      collapsed: false,
    };

    this.graphCoreService.addNode(node);
    return nodeId;
  }

  public refreshNodeGraphInterfaces(nodeId: string): void {
    const materialXNode = this.nodeMap.get(nodeId);
    if (
      !materialXNode ||
      !(materialXNode instanceof this.materialXWasmService.module.NodeGraph)
    ) {
      return;
    }

    const node = this.graphCoreService.currentGraph.nodes.get(nodeId);
    if (!node) return;

    // Create maps of existing socket IDs by name to preserve them
    const existingInputIds = new Map<string, string>();
    const existingOutputIds = new Map<string, string>();

    node.inputs.forEach((input) => existingInputIds.set(input.name, input.id));
    node.outputs.forEach((output) =>
      existingOutputIds.set(output.name, output.id),
    );

    // Clear existing inputs/outputs
    node.inputs = [];
    node.outputs = [];

    // Discover interface inputs by scanning internal nodes for interfacename attributes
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

    // Create inputs from discovered interface names
    discoveredInterfaceInputs.forEach((type, inputName) => {
      const existingInput = materialXNode.getInput(inputName);

      node.inputs.push({
        id:
          existingInputIds.get(inputName) ||
          this.graphCoreService.generateNodeId(),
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

    // Rebuild outputs from MaterialX interface outputs
    const interfaceOutputs = materialXNode.getOutputs();
    interfaceOutputs.forEach((output: any) => {
      const outputName = output.getName();
      node.outputs.push({
        id:
          existingOutputIds.get(outputName) ||
          this.graphCoreService.generateNodeId(),
        name: outputName,
        type: output.getType(),
        connections: [],
        attributes: this.getAttributes(output),
      });
    });

    // Restore connection states for inputs/outputs
    const graph = this.graphCoreService.currentGraph;

    // Restore output connections
    node.outputs.forEach((output) => {
      const connections = Array.from(graph.connections.values()).filter(
        (conn) => conn.fromNodeId === nodeId && conn.fromOutputId === output.id,
      );
      output.connections = connections.map((conn) => conn.toInputId);
    });

    // Restore input connections
    node.inputs.forEach((input) => {
      const connection = Array.from(graph.connections.values()).find(
        (conn) => conn.toNodeId === nodeId && conn.toInputId === input.id,
      );
      if (connection) {
        input.connected = true;
        input.connectionId = connection.id;
      }
    });

    // Trigger graph update
    this.graphCoreService['graphSubject'].next(
      this.graphCoreService.currentGraph,
    );
  }

  addStandaloneIO(
    nodeGraph: any,
    nodeDefId: string,
    nodeId: string,
    position: NodePosition,
    nodeName: string,
    category: string,
    type: string,
  ): string {
    const instanceName = nodeGraph.createValidChildName(nodeName);
    let materialXNode: any;
    let inputs: NodeInput[] = [];
    let outputs: NodeOutput[] = [];

    if (category === 'input') {
      // Create MaterialX input node
      materialXNode = nodeGraph.addInput(instanceName, type);

      // Set default value for the input
      this.setValue(materialXNode, type, instanceName, 'input', null, null);

      // Input nodes have both input (to set value) and output (to connect to other nodes)
      inputs = [
        {
          id: this.graphCoreService.generateNodeId(),
          name: 'value',
          type: type,
          value: this.TYPE_DEFAULTS[type] || null,
          connected: false,
        },
      ];
      outputs = [
        {
          id: this.graphCoreService.generateNodeId(),
          name: 'out',
          type: type,
          connections: [],
        },
      ];
    } else if (category === 'output') {
      // Create MaterialX output node
      materialXNode = nodeGraph.addOutput(instanceName, type);

      // Output nodes have both input (to receive values) and output (to expose result)
      inputs = [
        {
          id: this.graphCoreService.generateNodeId(),
          name: 'in',
          type: type,
          value: this.TYPE_DEFAULTS[type] || null,
          connected: false,
        },
      ];
      outputs = [
        {
          id: this.graphCoreService.generateNodeId(),
          name: 'out',
          type: type,
          connections: [],
        },
      ];
    }

    // Store reference to the MaterialX node
    this.nodeMap.set(nodeId, materialXNode);

    // Create the frontend graph node representation
    const node: GraphNode = {
      id: nodeId,
      name: instanceName,
      category: category,
      nodeDefId,
      position,
      inputs,
      outputs,
      collapsed: false,
    };

    // Add to the graph core service
    this.graphCoreService.addNode(node);
    return nodeId;
  }

  public getCurrentNodeGraph(): any | null {
    const currentObjectUuid = this.graphCoreService.currentObjectUuid;
    if (!currentObjectUuid) return null;

    // Check if we're in a subgraph
    if (currentObjectUuid.endsWith('_subgraph')) {
      // Extract the parent node ID from the subgraph UUID
      const parentNodeId = currentObjectUuid.replace('_subgraph', '');
      return this.nodeMap.get(parentNodeId);
    }

    return null;
  }

  addNode(
    nodeDefId: string,
    position: NodePosition,
    name: string,
    category: string,
    type: string,
  ): string {
    const nodeId = this.graphCoreService.generateNodeId();
    const nodeName = name || `Node_${nodeId}`;
    const currentNodeGraph = this.getCurrentNodeGraph();

    if (category === 'input' || category === 'output') {
      if (currentNodeGraph) {
        return this.addStandaloneIO(
          currentNodeGraph,
          nodeDefId,
          nodeId,
          position,
          nodeName,
          category,
          type,
        );
      } else {
        return this.addStandaloneIO(
          this.materialXDoc,
          nodeDefId,
          nodeId,
          position,
          nodeName,
          category,
          type,
        );
      }
    }

    const nodeGraphs = this.materialXDoc.getNodeGraph(nodeDefId);
    if (nodeGraphs && !this.graphCoreService.isInSubgraph) {
      return this.addNodeGraphInstance(nodeGraphs, nodeId, nodeDefId, position);
    }

    const nodeDef = this.materialXDoc.getNodeDef(nodeDefId);
    if (!nodeDef) {
      return '';
    }

    let materialXNode;
    if (currentNodeGraph) {
      materialXNode = currentNodeGraph.addNodeInstance(
        nodeDef,
        this.materialXDoc.createValidChildName(nodeName),
      );
    } else {
      materialXNode = this.materialXDoc.addNodeInstance(
        nodeDef,
        this.materialXDoc.createValidChildName(nodeName),
      );
    }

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
      category: nodeDef.getNodeGroup(),
      nodeDefId,
      position,
      inputs,
      outputs,
      collapsed: false,
    };

    this.graphCoreService.addNode(node);
    return nodeId;
  }

  removeNode(nodeId: string): void {
    const materialXItem = this.nodeMap.get(nodeId);
    if (materialXItem) {
      this.materialXDoc.removeChild(materialXItem.getName());
      this.nodeMap.delete(nodeId);
    }

    this.graphCoreService.removeNode(nodeId);
  }

  updateNodeInputValue(
    nodeId: string,
    inputName: string,
    value: any,
    type: string,
  ): void {
    const materialXNode = this.nodeMap.get(nodeId);
    const actualValue = type === 'string' ? value?.xmlValue || value : value;

    if (materialXNode) {
      const input = materialXNode.getInput(inputName);
      if (input && !input.getConnectedNode()) {
        this.setValue(
          materialXNode,
          type,
          inputName,
          'input',
          actualValue,
          null,
        );
        this.graphCoreService.updateNodeInputValue(
          nodeId,
          inputName,
          actualValue,
        );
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
    const safeValue =
      mode === 'input' ? (value ?? this.TYPE_DEFAULTS[type]) : value;

    const actualTarget =
      mode === 'output' ? materialXNode.addOutput(name, type) : target;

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
          actualTarget.setInputValueVector2(
            name,
            this.createVectorOrMatrix(type, v),
          );
        } catch {
          actualTarget.setValueVector2(this.createVectorOrMatrix(type, v));
        }
      },
      vector3: (v) => {
        try {
          actualTarget.setInputValueVector3(
            name,
            this.createVectorOrMatrix(type, v),
          );
        } catch {
          actualTarget.setValueVector3(this.createVectorOrMatrix(type, v));
        }
      },
      vector4: (v) => {
        try {
          actualTarget.setInputValueVector4(
            name,
            this.createVectorOrMatrix(type, v),
          );
        } catch {
          actualTarget.setValueVector4(this.createVectorOrMatrix(type, v));
        }
      },
      color3: (v) => {
        try {
          actualTarget.setInputValueColor3(
            name,
            this.createVectorOrMatrix(type, v),
          );
        } catch {
          actualTarget.setValueColor3(this.createVectorOrMatrix(type, v));
        }
      },
      color4: (v) => {
        try {
          actualTarget.setInputValueColor4(
            name,
            this.createVectorOrMatrix(type, v),
          );
        } catch {
          actualTarget.setValueColor4(this.createVectorOrMatrix(type, v));
        }
      },
      matrix33: (v) => {
        try {
          actualTarget.setInputValueMatrix33(
            name,
            this.createVectorOrMatrix(type, v),
          );
        } catch {
          actualTarget.setValueMatrix33(this.createVectorOrMatrix(type, v));
        }
      },
      matrix44: (v) => {
        try {
          actualTarget.setInputValueMatrix44(
            name,
            this.createVectorOrMatrix(type, v),
          );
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

  private extractInputsFromMaterialXNode(
    nodeDef: any,
    materialXNode: any,
  ): NodeInput[] {
    const inputs: NodeInput[] = [];
    const processedInputs = new Set<string>();

    // Function to recursively collect inputs from inheritance chain
    const collectInputsFromNodeDef = (currentNodeDef: any) => {
      if (!currentNodeDef) return;

      // First, process inherited inputs
      if (currentNodeDef.hasInheritString()) {
        const inheritedNodeDef = this.materialXDoc.getNodeDef(
          currentNodeDef.getInheritString(),
        );
        if (inheritedNodeDef) {
          collectInputsFromNodeDef(inheritedNodeDef);
        }
      }

      // Then process current nodedef inputs (these will override inherited ones)
      const nodeInputs = currentNodeDef.getInputs() as any[];
      nodeInputs.forEach((input: any) => {
        const inputName = input.getName();

        // Add or update the input in MaterialX node
        if (!materialXNode.getInput(inputName)) {
          materialXNode.addInputFromNodeDef(inputName);
        }

        // Set value if needed
        if (input.getValue() === null) {
          this.setValue(
            materialXNode,
            input.getType(),
            inputName,
            'input',
            null,
            null,
          );
        }

        // Create or update the input in our list (override if exists)
        const existingIndex = inputs.findIndex((inp) => inp.name === inputName);
        const inputData = {
          id:
            existingIndex >= 0
              ? inputs[existingIndex].id
              : this.graphCoreService.generateNodeId(),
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

    // Start the recursive collection from the current nodedef
    collectInputsFromNodeDef(nodeDef);

    return inputs;
  }

  addCustomNodeGraph(nodeGraphName: string, position: NodePosition): string {
    const nodeId = this.graphCoreService.generateNodeId();

    // Create an empty nodegraph in MaterialX
    const nodeGraph = this.materialXDoc.addNodeGraph(nodeGraphName);

    // Store reference to the empty nodegraph
    this.nodeMap.set(nodeId, nodeGraph);

    // Create frontend representation with no inputs/outputs initially
    const node: GraphNode = {
      id: nodeId,
      name: nodeGraphName,
      category: 'nodegraph',
      nodeDefId: nodeGraphName,
      position,
      inputs: [],
      outputs: [],
      collapsed: false,
    };

    this.graphCoreService.addNode(node);
    return nodeId;
  }

  private extractOutputsFromMaterialXNode(
    nodeDef: any,
    materialXNode: any,
  ): NodeOutput[] {
    const outputs: NodeOutput[] = [];
    const processedOutputs = new Set<string>();

    // Function to recursively collect outputs from inheritance chain
    const collectOutputsFromNodeDef = (currentNodeDef: any) => {
      if (!currentNodeDef) return;

      // First, process inherited outputs
      if (currentNodeDef.hasInheritString()) {
        const inheritedNodeDef = this.materialXDoc.getNodeDef(
          currentNodeDef.getInheritString(),
        );
        if (inheritedNodeDef) {
          collectOutputsFromNodeDef(inheritedNodeDef);
        }
      }

      // Then process current nodedef outputs (these will override inherited ones)
      const nodeOutputs = currentNodeDef.getOutputs() as any[];
      nodeOutputs.forEach((output: any) => {
        const outputName = output.getName();

        // Handle output creation/update in MaterialX node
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

        // Create or update the output in our list (override if exists)
        const existingIndex = outputs.findIndex(
          (out) => out.name === outputName,
        );
        const outputData = {
          id:
            existingIndex >= 0
              ? outputs[existingIndex].id
              : this.graphCoreService.generateNodeId(),
          name: outputName,
          type: output.getType(),
          connections:
            existingIndex >= 0 ? outputs[existingIndex].connections : [],
          attributes: this.getAttributes(output),
        };

        if (existingIndex >= 0) {
          outputs[existingIndex] = outputData; // Override existing
        } else {
          outputs.push(outputData); // Add new
        }

        processedOutputs.add(outputName);
      });
    };

    // Start the recursive collection from the current nodedef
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

  public autoArrangeNodes(nodes: GraphNode[]): void {
    if (nodes.length === 0) return;

    const HORIZONTAL_SPACING = 500;
    const VERTICAL_SPACING = 500;
    const MARGIN = 100;

    // Step 1: Build connection graph
    const outgoing = new Map<string, string[]>();
    const incoming = new Map<string, string[]>();
    const inDegree = new Map<string, number>();

    nodes.forEach((node) => {
      outgoing.set(node.id, []);
      incoming.set(node.id, []);
      inDegree.set(node.id, 0);
    });

    const connections = this.graphCoreService.currentGraph.connections;
    connections.forEach((conn) => {
      if (
        nodes.some((n) => n.id === conn.fromNodeId) &&
        nodes.some((n) => n.id === conn.toNodeId)
      ) {
        outgoing.get(conn.fromNodeId)!.push(conn.toNodeId);
        incoming.get(conn.toNodeId)!.push(conn.fromNodeId);
        inDegree.set(conn.toNodeId, inDegree.get(conn.toNodeId)! + 1);
      }
    });

    // Step 2: Find source nodes (nodes with no inputs)
    const sourceNodes = nodes.filter((node) => inDegree.get(node.id) === 0);

    // Step 3: Trace all flow paths from each source
    const nodeLevels = new Map<string, number>();
    const processedPaths = new Set<string>();

    sourceNodes.forEach((source) => {
      this.traceFlowPaths(source.id, 0, outgoing, nodeLevels, processedPaths);
    });

    // Handle disconnected nodes
    nodes.forEach((node) => {
      if (!nodeLevels.has(node.id)) {
        nodeLevels.set(node.id, 0);
      }
    });

    // Step 4: Group nodes by level and sort within each level
    const levelGroups = new Map<number, string[]>();
    const maxLevel = Math.max(...Array.from(nodeLevels.values()));

    for (let level = 0; level <= maxLevel; level++) {
      levelGroups.set(level, []);
    }

    nodeLevels.forEach((level, nodeId) => {
      levelGroups.get(level)!.push(nodeId);
    });

    // Step 5: Sort nodes within each level by connection patterns
    levelGroups.forEach((nodeIds, level) => {
      nodeIds.sort((a, b) => {
        // Sort by number of connections to previous level
        const aPrevConnections = incoming
          .get(a)!
          .filter((sourceId) => nodeLevels.get(sourceId)! < level).length;
        const bPrevConnections = incoming
          .get(b)!
          .filter((sourceId) => nodeLevels.get(sourceId)! < level).length;

        if (aPrevConnections !== bPrevConnections) {
          return bPrevConnections - aPrevConnections;
        }

        // Secondary sort by connections to next level
        const aNextConnections = outgoing
          .get(a)!
          .filter((targetId) => nodeLevels.get(targetId)! > level).length;
        const bNextConnections = outgoing
          .get(b)!
          .filter((targetId) => nodeLevels.get(targetId)! > level).length;

        return bNextConnections - aNextConnections;
      });
    });

    // Step 6: Position nodes following the flow
    levelGroups.forEach((nodeIds, level) => {
      const x = MARGIN + level * HORIZONTAL_SPACING;

      // Calculate total height needed for this level
      const totalHeight = (nodeIds.length - 1) * VERTICAL_SPACING;
      const startY = MARGIN + Math.max(50, (800 - totalHeight) / 2);

      nodeIds.forEach((nodeId, index) => {
        const y = startY + index * VERTICAL_SPACING;
        const node = nodes.find((n) => n.id === nodeId)!;

        node.position = { x, y };
        this.graphCoreService.updateNodePosition(node.id, node.position);
      });
    });
  }

  private traceFlowPaths(
    nodeId: string,
    currentLevel: number,
    outgoing: Map<string, string[]>,
    nodeLevels: Map<string, number>,
    processedPaths: Set<string>,
  ): void {
    // Set or update the level for this node (use maximum level found)
    const existingLevel = nodeLevels.get(nodeId) || 0;
    nodeLevels.set(nodeId, Math.max(existingLevel, currentLevel));

    const pathKey = `${nodeId}-${currentLevel}`;
    if (processedPaths.has(pathKey)) {
      return; // Avoid infinite loops
    }
    processedPaths.add(pathKey);

    // Follow all outgoing connections
    const children = outgoing.get(nodeId) || [];
    children.forEach((childId) => {
      this.traceFlowPaths(
        childId,
        currentLevel + 1,
        outgoing,
        nodeLevels,
        processedPaths,
      );
    });
  }

  private createInputsDirectlyFromInternalNode(internalNode: any): NodeInput[] {
    const inputs: NodeInput[] = [];
    const nodeInputs = internalNode.getInputs();

    nodeInputs.forEach((input: any) => {
      inputs.push({
        id: this.graphCoreService.generateNodeId(),
        name: input.getName(),
        type: input.getType(),
        value: this.getNodeValue(input), // Gets actual configured value
        connected: !!input.getConnectedNode(),
        attributes: this.getAttributes(input),
      });
    });

    return inputs;
  }

  private createOutputsDirectlyFromInternalNode(
    internalNode: any,
  ): NodeOutput[] {
    const outputs: NodeOutput[] = [];

    outputs.push({
      id: this.graphCoreService.generateNodeId(),
      name: 'out', // Standard default output name
      type: internalNode.getType() || 'float',
      connections: [],
      attributes: {},
    });

    const instanceOutputs = internalNode.getOutputs();
    instanceOutputs.forEach((output: any) => {
      if (output.getName() !== 'out') {
        outputs.push({
          id: this.graphCoreService.generateNodeId(),
          name: output.getName(),
          type: output.getType(),
          connections: [],
          attributes: this.getAttributes(output),
        });
      }
    });

    return outputs;
  }

  public getSubgraphNodes(nodeId: string): SubgraphData {
    const materialXNode = this.nodeMap.get(nodeId);
    if (
      !materialXNode ||
      !(materialXNode instanceof this.materialXWasmService.module.NodeGraph)
    ) {
      return { nodes: [], connections: [] };
    }

    const nodes: GraphNode[] = [];
    const connections: NodeConnection[] = [];
    const nodeIdMapping = new Map<string, string>();

    const internalNodes = materialXNode.getNodes();

    internalNodes.forEach((internalNode: any) => {
      const graphNodeId = this.graphCoreService.generateNodeId();
      const materialXNodeName = internalNode.getName();

      nodeIdMapping.set(materialXNodeName, graphNodeId);

      const inputs = this.createInputsDirectlyFromInternalNode(internalNode);
      const outputs = this.createOutputsDirectlyFromInternalNode(internalNode);

      const graphNode: GraphNode = {
        id: graphNodeId,
        name: materialXNodeName,
        category: internalNode.getCategory(),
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

    // Discover interface inputs by scanning internal nodes for interfacename attributes
    const discoveredInterfaceInputs = new Map<string, string>(); // name -> type

    internalNodes.forEach((internalNode: any) => {
      const inputs = internalNode.getInputs();
      inputs.forEach((input: any) => {
        if (input.hasInterfaceName()) {
          const interfaceName = input.getInterfaceName();
          const interfaceType = input.getType();

          // Store the interface input if not already discovered
          if (!discoveredInterfaceInputs.has(interfaceName)) {
            discoveredInterfaceInputs.set(interfaceName, interfaceType);
          }
        }
      });
    });

    // Create standalone input nodes for discovered interfaces
    discoveredInterfaceInputs.forEach((type, inputName) => {
      const graphNodeId = this.graphCoreService.generateNodeId();

      nodeIdMapping.set(inputName, graphNodeId);

      const graphNode: GraphNode = {
        id: graphNodeId,
        name: inputName,
        category: 'input',
        nodeDefId: type,
        position: { x: 100, y: 100 },
        inputs: [
          {
            id: this.graphCoreService.generateNodeId(),
            name: 'value',
            type: type,
            value: this.TYPE_DEFAULTS[type] || null,
            connected: false,
          },
        ],
        outputs: [
          {
            id: this.graphCoreService.generateNodeId(),
            name: 'out',
            type: type,
            connections: [],
          },
        ],
        collapsed: false,
      };

      nodes.push(graphNode);
    });

    // Process nodegraph interface outputs (standalone output nodes)
    const interfaceOutputs = materialXNode.getOutputs();
    interfaceOutputs.forEach((interfaceOutput: any) => {
      const graphNodeId = this.graphCoreService.generateNodeId();
      const outputName = interfaceOutput.getName();

      nodeIdMapping.set(outputName, graphNodeId);

      const graphNode: GraphNode = {
        id: graphNodeId,
        name: outputName,
        category: 'output',
        nodeDefId: interfaceOutput.getType(),
        position: { x: 100, y: 100 },
        inputs: [
          {
            id: this.graphCoreService.generateNodeId(),
            name: 'in',
            type: interfaceOutput.getType(),
            value: null,
            connected: false,
          },
        ],
        outputs: [
          {
            id: this.graphCoreService.generateNodeId(),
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
            const sourceNode = nodes.find((n) => n.id === sourceGraphId);
            const targetNode = nodes.find((n) => n.id === targetGraphId);

            if (sourceNode && targetNode) {
              const outputName = input.hasOutputString()
                ? input.getOutputString()
                : 'out';
              const inputName = input.getName();

              const sourceOutput = sourceNode.outputs.find(
                (o) => o.name === outputName,
              );
              const targetInput = targetNode.inputs.find(
                (i) => i.name === inputName,
              );

              if (sourceOutput && targetInput) {
                const connectionId =
                  this.graphCoreService.generateConnectionId();

                const connection: NodeConnection = {
                  id: connectionId,
                  fromNodeId: sourceGraphId,
                  fromOutputId: sourceOutput.id,
                  toNodeId: targetGraphId,
                  toInputId: targetInput.id,
                  type: sourceOutput.type,
                };

                connections.push(connection);

                // Update socket states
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
            const sourceNode = nodes.find((n) => n.id === sourceGraphId);
            const targetNode = nodes.find((n) => n.id === targetGraphId);

            if (sourceNode && targetNode) {
              const inputName = input.getName();

              const sourceOutput = sourceNode.outputs.find(
                (o) => o.name === 'out',
              );
              const targetInput = targetNode.inputs.find(
                (i) => i.name === inputName,
              );

              if (sourceOutput && targetInput) {
                const connectionId =
                  this.graphCoreService.generateConnectionId();

                const connection: NodeConnection = {
                  id: connectionId,
                  fromNodeId: sourceGraphId,
                  fromOutputId: sourceOutput.id,
                  toNodeId: targetGraphId,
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

    // Process interface output connections
    interfaceOutputs.forEach((interfaceOutput: any) => {
      if (interfaceOutput.hasNodeName()) {
        const sourceNodeName = interfaceOutput.getNodeName();
        const outputGraphId = nodeIdMapping.get(interfaceOutput.getName());
        const sourceGraphId = nodeIdMapping.get(sourceNodeName);

        if (sourceGraphId && outputGraphId) {
          const sourceNode = nodes.find((n) => n.id === sourceGraphId);
          const outputNode = nodes.find((n) => n.id === outputGraphId);

          if (sourceNode && outputNode) {
            const outputName = interfaceOutput.hasOutputString()
              ? interfaceOutput.getOutputString()
              : 'out';

            const sourceOutput = sourceNode.outputs.find(
              (o) => o.name === outputName,
            );
            const targetInput = outputNode.inputs.find((i) => i.name === 'in');

            if (sourceOutput && targetInput) {
              const connectionId = this.graphCoreService.generateConnectionId();

              const connection: NodeConnection = {
                id: connectionId,
                fromNodeId: sourceGraphId,
                fromOutputId: sourceOutput.id,
                toNodeId: outputGraphId,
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

    // Auto-arrange nodes before returning
    this.autoArrangeNodes(nodes);

    return { nodes, connections };
  }

  clearCaches(): void {
    this.nodeMap.clear();
  }
}
