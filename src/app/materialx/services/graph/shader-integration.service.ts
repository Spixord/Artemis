// shader-integration.service.ts
import { inject, Injectable } from '@angular/core';
import { MaterialXShaderService } from '@app/materialx/services/materialx-shader.service';
import { SceneCoreService } from '@services/scene-core.service';
import { ViewportShadingService } from '@services/viewport-shading.service';
import { ShaderBallUtilsService } from '@app/materialx/services/shader-ball-utils.service';
import { MaterialXNodeOperationsService } from './materialx-node-operations.service';
import { GraphCoreService } from './graph-core.service';
import * as THREE from 'three';

@Injectable({
  providedIn: 'root',
})
export class ShaderIntegrationService {
  private readonly materialXShaderService = inject(MaterialXShaderService);
  private readonly sceneCoreService = inject(SceneCoreService);
  private readonly viewportShadingService = inject(ViewportShadingService);
  private readonly shaderBallUtilsService = inject(ShaderBallUtilsService);
  private readonly materialXNodeService = inject(
    MaterialXNodeOperationsService,
  );
  private readonly graphCoreService = inject(GraphCoreService);

  private lastUniformUpdate = 0;
  private uniformUpdateCache = new Map<string, any>();
  private materialNodeCache = new Set<string>();
  private uniformLocationCache = new Map<string, string>();
  private materialConnectivityCache = new Map<string, boolean>();
  private cacheValid = true;

  updateUniformValueDirectly(
    obj: THREE.Mesh,
    nodeId: string,
    inputName: string,
    value: any,
    type: string,
  ): void {
    // Update the MaterialX document first
    this.materialXNodeService.updateNodeInputValue(
      nodeId,
      inputName,
      value,
      type,
    );

    this.updateUniformsDirectlyIfConnectedToMaterial(
      obj,
      nodeId,
      inputName,
      value,
      type,
    );
  }

  private shouldUpdateUniforms(): boolean {
    const now = performance.now();
    if (now - this.lastUniformUpdate < 16) {
      // Limit to 60fps
      return false;
    }
    this.lastUniformUpdate = now;
    return true;
  }

  private shouldIgnoreUniform(uniformName: string): boolean {
    const ignoreList = [
      'u_envRadianceMips',
      'u_envRadianceSamples',
      'u_alphaThreshold',
    ];

    return ignoreList.includes(uniformName);
  }

  private updateMaterialUniforms(
    material: THREE.RawShaderMaterial,
    nodeId: string,
    inputName: string,
    value: any,
    type: string,
  ): boolean {
    if (!material?.uniforms || this.shouldIgnoreUniform(inputName)) {
      return false;
    }

    const cacheKey = `${inputName}_${nodeId}`;
    let uniformName = this.uniformLocationCache.get(cacheKey);

    if (!uniformName) {
      const nodeMap = this.materialXNodeService.getNodeMap;
      const materialXNode = nodeMap.get(nodeId);
      uniformName = materialXNode
        ? `${materialXNode.getName()}_${inputName}`
        : inputName;
      this.uniformLocationCache.set(cacheKey, uniformName);
    }

    const uniform =
      material.uniforms[uniformName] ?? material.uniforms[inputName];

    if (uniform) {
      this.updateMaterialUniform(uniform, value, type);
      return true;
    }

    return false;
  }

  private updateUniformsDirectlyIfConnectedToMaterial(
    selectedObject: THREE.Mesh,
    nodeId: string,
    inputName: string,
    value: any,
    type: string,
  ): void {
    if (!this.shouldUpdateUniforms()) {
      return;
    }

    const cacheKey = `${nodeId}_${inputName}`;
    const cachedValue = this.uniformUpdateCache.get(cacheKey);

    // Only update if value actually changed
    if (cachedValue === value) {
      return;
    }

    this.uniformUpdateCache.set(cacheKey, value);

    const connectedMaterialId = this.getConnectedMaterialId(nodeId);
    if (!connectedMaterialId) return;

    if (selectedObject && type === 'filename') {
      this.materialXShaderService.updateShaderForGeometry(
        selectedObject,
        this.viewportShadingService.currentMode,
      );
      return;
    }

    // Handle shader ball case when no real object is selected
    if (!selectedObject || selectedObject.uuid === 'shaderball_default') {
      this.updateShaderBallUniforms(nodeId, inputName, value, type);
      return;
    }

    // Handle regular scene objects
    if (!(selectedObject instanceof THREE.Mesh) || !selectedObject.material) {
      return;
    }

    const material =
      this.viewportShadingService.currentMode === 'material'
        ? (selectedObject.material as THREE.RawShaderMaterial)
        : (selectedObject.userData['MaterialX'] as THREE.RawShaderMaterial);

    if (this.updateMaterialUniforms(material, nodeId, inputName, value, type)) {
      this.sceneCoreService.render();
    }

    // Also update shader ball if it exists
    this.updateShaderBallUniforms(nodeId, inputName, value, type);
  }

  updateShaderBallUniforms(
    nodeId: string,
    inputName: string,
    value: any,
    type: string,
  ): void {
    const child = this.materialXShaderService.shaderBall;
    if (
      child instanceof THREE.Mesh &&
      child.material instanceof THREE.RawShaderMaterial
    ) {
      if (
        this.updateMaterialUniforms(
          child.material,
          nodeId,
          inputName,
          value,
          type,
        )
      ) {
        this.shaderBallUtilsService.render();
      }
    }
  }

  private getConnectedMaterialId(nodeId: string): string | null {
    // Check cache first
    if (this.materialNodeCache.has(nodeId)) {
      return nodeId;
    }

    // This would need to be injected from MaterialAssignmentService
    // For now, simplified implementation
    return this.isNodeConnectedToMaterial(nodeId) ? nodeId : null;
  }

  public wasConnectedToMaterialBeforeDisconnect(connectionId: string): boolean {
    const graph = this.graphCoreService.currentGraph;
    const connection = graph.connections.get(connectionId);

    if (!connection) return false;

    // Check if the fromNode was connected to a material node before this disconnection
    return this.isNodeConnectedToMaterial(connection.fromNodeId);
  }

  private buildMaterialConnectivityCache(): void {
    this.materialConnectivityCache.clear();
    const graph = this.graphCoreService.currentGraph;
    const nodeMap = this.materialXNodeService.getNodeMap;

    // Find all material nodes first
    const materialNodes = new Set<string>();
    for (const [nodeId] of graph.nodes) {
      const materialXNode = nodeMap.get(nodeId);
      if (materialXNode?.getType() === 'material') {
        materialNodes.add(nodeId);
      }
    }

    // Reverse BFS from all material nodes to mark connected nodes
    const visited = new Set<string>();
    const queue = Array.from(materialNodes);

    // Mark all material nodes as connected
    materialNodes.forEach((nodeId) => {
      this.materialConnectivityCache.set(nodeId, true);
      visited.add(nodeId);
    });

    while (queue.length > 0) {
      const currentNodeId = queue.shift()!;

      // Find all nodes that connect TO this node (reverse direction)
      graph.connections.forEach((conn) => {
        if (conn.toNodeId === currentNodeId && !visited.has(conn.fromNodeId)) {
          visited.add(conn.fromNodeId);
          this.materialConnectivityCache.set(conn.fromNodeId, true);
          queue.push(conn.fromNodeId);
        }
      });
    }

    // Mark unvisited nodes as not connected
    for (const [nodeId] of graph.nodes) {
      if (!this.materialConnectivityCache.has(nodeId)) {
        this.materialConnectivityCache.set(nodeId, false);
      }
    }
  }

  public isNodeConnectedToMaterial(nodeId: string): boolean {
    if (!this.cacheValid) {
      this.buildMaterialConnectivityCache();
      this.cacheValid = true;
    }
    return this.materialConnectivityCache.get(nodeId) || false;
  }

  public invalidateConnectivityCache(): void {
    this.cacheValid = false;
  }

  private updateMaterialUniform(uniform: any, value: any, type: string): void {
    switch (type) {
      case 'float':
      case 'integer':
      case 'boolean':
      case 'string':
        uniform.value = value?.uniformValue || value;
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
    }
  }

  invalidateMaterialNodeCache(nodeId?: string): void {
    if (nodeId) {
      this.materialNodeCache.delete(nodeId);
    } else {
      this.materialNodeCache.clear();
    }
  }

  invalidateUniformCache(nodeId?: string): void {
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

  clearCaches(): void {
    this.materialNodeCache.clear();
    this.uniformLocationCache.clear();
    this.uniformUpdateCache?.clear();
  }
}
