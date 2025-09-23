// materialx-node-operations.service.ts
import { inject, Injectable } from '@angular/core';
import {
  GraphNode,
  NodeInput,
  NodeOutput,
  NodePosition,
} from '@app/materialx/interfaces/materialx.types';
import { NodePaletteService } from '@app/materialx/services/node-palette.service';
import { MaterialXWasmService } from '@app/materialx/services/materialx-wasm.service';
import { GraphCoreService } from './graph-core.service';

@Injectable({
  providedIn: 'root',
})
export class MaterialXNodeOperationsService {
  private readonly graphCoreService = inject(GraphCoreService);
  private readonly materialXWasmService = inject(MaterialXWasmService);
  private readonly nodePaletteService = inject(NodePaletteService);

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

  addNode(nodeDefId: string, position: NodePosition, name?: string): string {
    const nodeId = this.graphCoreService.generateNodeId();
    const nodeName = `${name}_${nodeId}` || `Node_${nodeId}`;

    // Create MaterialX node first
    const nodeDef = this.materialXDoc.getNodeDef(nodeDefId);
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

    this.graphCoreService.addNode(node);
    return nodeId;
  }

  removeNode(nodeId: string): void {
    const materialXNode = this.nodeMap.get(nodeId);
    if (materialXNode) {
      this.materialXDoc.removeChild(materialXNode.getName());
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

    if (materialXNode) {
      const input = materialXNode.getInput(inputName);
      if (input && !input.getConnectedNode()) {
        this.setValue(materialXNode, type, inputName, 'input', value, null);
        this.graphCoreService.updateNodeInputValue(nodeId, inputName, value);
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
        id: this.graphCoreService.generateNodeId(),
        name: input.getName(),
        type: input.getType(),
        value: this.getNodeValue(input),
        connected: !!input.getConnectedNode(),
        attributes: this.getAttributes(input),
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
        id: this.graphCoreService.generateNodeId(),
        name: output.getName(),
        type: output.getType(),
        connections: [],
        attributes: this.getAttributes(output),
      });
    });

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

  clearCaches(): void {
    this.nodeMap.clear();
  }
}
