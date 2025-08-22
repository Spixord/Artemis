import { Injectable } from '@angular/core';
import {
  MaterialXNode,
  MaterialXNodeDefinition,
} from '@app/materialx/interfaces/materialx.types';

@Injectable({
  providedIn: 'root',
})
export class MaterialXNodeFactoryService {
  private nodeDefinitions: Record<string, MaterialXNodeDefinition> = {};

  constructor() {
    this.initializeStandardNodes();
  }

  createNode(type: string, position?: { x: number; y: number }): MaterialXNode {
    const definition = this.nodeDefinitions[type];
    if (!definition) {
      throw new Error(`Unknown node type: ${type}`);
    }

    const inputs: Record<string, any> = {};
    const outputs: Record<string, any> = {};

    // Create inputs from definition
    Object.entries(definition.inputs).forEach(([name, inputDef]) => {
      inputs[name] = {
        name,
        type: inputDef.type,
        value: inputDef.defaultValue,
        connected: false,
      };
    });

    // Create outputs from definition
    Object.entries(definition.outputs).forEach(([name, outputDef]) => {
      outputs[name] = {
        name,
        type: outputDef.type,
      };
    });

    return {
      id: this.generateNodeId(),
      type,
      name: `${type}_${Date.now()}`,
      category: definition.category,
      inputs,
      outputs,
      position: position || { x: 0, y: 0 },
    };
  }

  getAvailableNodeTypes(): string[] {
    return Object.keys(this.nodeDefinitions);
  }

  getNodeDefinition(type: string): MaterialXNodeDefinition | undefined {
    return this.nodeDefinitions[type];
  }

  registerNodeDefinition(
    type: string,
    definition: MaterialXNodeDefinition,
  ): void {
    this.nodeDefinitions[type] = definition;
  }

  private generateNodeId(): string {
    return `node_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  private initializeStandardNodes(): void {
    // Standard Surface Shader
    this.nodeDefinitions['standard_surface'] = {
      type: 'standard_surface',
      category: 'surface',
      inputs: {
        base: { type: 'float', defaultValue: 0.8 },
        base_color: { type: 'color3', defaultValue: [0.8, 0.8, 0.8] },
        metalness: { type: 'float', defaultValue: 0.0 },
        specular_roughness: { type: 'float', defaultValue: 0.2 },
      },
      outputs: {
        out: { type: 'surfaceshader' },
      },
    };

    // Image node for textures
    this.nodeDefinitions['image'] = {
      type: 'image',
      category: 'texture',
      inputs: {
        file: { type: 'filename', defaultValue: '' },
        texcoord: { type: 'vector2', defaultValue: [0, 0] },
      },
      outputs: {
        out: { type: 'color3' },
      },
    };

    // Noise generator
    this.nodeDefinitions['noise3d'] = {
      type: 'noise3d',
      category: 'procedural',
      inputs: {
        position: { type: 'vector3', defaultValue: [0, 0, 0] },
        amplitude: { type: 'float', defaultValue: 1.0 },
        octaves: { type: 'integer', defaultValue: 3 },
        lacunarity: { type: 'float', defaultValue: 2.0 },
        diminish: { type: 'float', defaultValue: 0.5 },
      },
      outputs: {
        out: { type: 'float' },
      },
    };

    // Mix node
    this.nodeDefinitions['mix'] = {
      type: 'mix',
      category: 'compositing',
      inputs: {
        fg: { type: 'color3', defaultValue: [1, 1, 1] },
        bg: { type: 'color3', defaultValue: [0, 0, 0] },
        mix: { type: 'float', defaultValue: 0.5 },
      },
      outputs: {
        out: { type: 'color3' },
      },
    };

    // Constant color
    this.nodeDefinitions['constant'] = {
      type: 'constant',
      category: 'input',
      inputs: {
        value: { type: 'color3', defaultValue: [0.5, 0.5, 0.5] },
      },
      outputs: {
        out: { type: 'color3' },
      },
    };
  }
}
