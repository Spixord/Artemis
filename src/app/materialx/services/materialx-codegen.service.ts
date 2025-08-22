import { Injectable } from '@angular/core';
import {
  MaterialXGraph,
  MaterialXNode,
} from '@app/materialx/interfaces/materialx.types';

@Injectable({
  providedIn: 'root',
})
export class MaterialXCodeGenService {
  private wasmModule: any = null;

  constructor() {}

  async initializeWASM(): Promise<void> {
    try {
      // In a real implementation, you'd load the MaterialX WASM module here
      // For now, we'll simulate this
      console.log('Initializing MaterialX WASM module...');

      // Simulated WASM loading
      await new Promise((resolve) => setTimeout(resolve, 100));
      this.wasmModule = { initialized: true };

      console.log('MaterialX WASM module initialized');
    } catch (error) {
      console.error('Failed to initialize MaterialX WASM:', error);
      throw error;
    }
  }

  generateGLSL(
    graph: MaterialXGraph,
    target: 'vertex' | 'fragment' = 'fragment',
  ): string {
    if (!this.wasmModule) {
      throw new Error('MaterialX WASM module not initialized');
    }

    // For now, generate a basic shader as placeholder
    // In production, this would use the actual MaterialX code generation
    return this.generatePlaceholderShader(graph, target);
  }

  generateShaderUniforms(graph: MaterialXGraph): Record<string, any> {
    const uniforms: Record<string, any> = {};

    graph.nodes.forEach((node) => {
      Object.entries(node.inputs).forEach(([inputName, input]) => {
        if (!input.connected && input.value !== undefined) {
          const uniformName = `u_${node.name}_${inputName}`;
          uniforms[uniformName] = { value: input.value };
        }
      });
    });

    return uniforms;
  }

  validateGraph(graph: MaterialXGraph): { isValid: boolean; errors: string[] } {
    const errors: string[] = [];

    // Check for required surface shader
    const hasSurfaceShader = graph.nodes.some(
      (node) => node.type === 'standard_surface' || node.category === 'surface',
    );

    if (!hasSurfaceShader) {
      errors.push('Graph must contain at least one surface shader node');
    }

    // Check for circular dependencies
    if (this.hasCircularDependencies(graph)) {
      errors.push('Graph contains circular dependencies');
    }

    // Check for disconnected required inputs
    graph.nodes.forEach((node) => {
      Object.entries(node.inputs).forEach(([inputName, input]) => {
        if (input.value === undefined && !input.connected) {
          // In a real implementation, you'd check node definitions for required inputs
          console.warn(
            `Node ${node.name} has disconnected input: ${inputName}`,
          );
        }
      });
    });

    return {
      isValid: errors.length === 0,
      errors,
    };
  }

  private generatePlaceholderShader(
    graph: MaterialXGraph,
    target: 'vertex' | 'fragment',
  ): string {
    if (target === 'vertex') {
      return `
        attribute vec3 position;
        attribute vec2 uv;
        attribute vec3 normal;

        uniform mat4 modelViewMatrix;
        uniform mat4 projectionMatrix;
        uniform mat3 normalMatrix;

        varying vec2 vUv;
        varying vec3 vNormal;
        varying vec3 vPosition;

        void main() {
          vUv = uv;
          vNormal = normalize(normalMatrix * normal);
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          vPosition = mvPosition.xyz;
          gl_Position = projectionMatrix * mvPosition;
        }
      `;
    } else {
      // Generate basic fragment shader based on graph
      const surfaceNode = graph.nodes.find(
        (node) => node.type === 'standard_surface',
      );

      return `
        precision mediump float;

        uniform vec3 u_base_color;
        uniform float u_metalness;
        uniform float u_roughness;

        varying vec2 vUv;
        varying vec3 vNormal;
        varying vec3 vPosition;

        void main() {
          vec3 baseColor = u_base_color;
          float metalness = u_metalness;
          float roughness = u_roughness;

          // Simple PBR approximation
          vec3 normal = normalize(vNormal);
          vec3 color = baseColor * (1.0 - metalness) + baseColor * metalness * 0.04;

          gl_FragColor = vec4(color, 1.0);
        }
      `;
    }
  }

  private hasCircularDependencies(graph: MaterialXGraph): boolean {
    const visited = new Set<string>();
    const recursionStack = new Set<string>();

    const hasCycle = (nodeId: string): boolean => {
      visited.add(nodeId);
      recursionStack.add(nodeId);

      // Get all nodes that this node depends on
      const dependencies = graph.connections
        .filter((conn) => conn.targetNodeId === nodeId)
        .map((conn) => conn.sourceNodeId);

      for (const depId of dependencies) {
        if (!visited.has(depId)) {
          if (hasCycle(depId)) return true;
        } else if (recursionStack.has(depId)) {
          return true;
        }
      }

      recursionStack.delete(nodeId);
      return false;
    };

    for (const node of graph.nodes) {
      if (!visited.has(node.id)) {
        if (hasCycle(node.id)) return true;
      }
    }

    return false;
  }
}
