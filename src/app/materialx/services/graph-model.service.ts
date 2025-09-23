// graph-model.service.ts (Refactored)
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import {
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
  private readonly objectSelectionService = inject(ObjectSelectionService);
  private readonly materialXShaderService = inject(MaterialXShaderService);
  private readonly viewportShadingService = inject(ViewportShadingService);

  constructor() {}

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
  }

  public clearObjectGraph(): void {
    this.graphCoreService.clearObjectGraph();
  }

  // Node Operations
  addNode(nodeDefId: string, position: NodePosition, name?: string): string {
    return this.materialXNodeService.addNode(nodeDefId, position, name);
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

  switchMaterialAtShaderBall(material: THREE.RawShaderMaterial): void {
    this.shaderIntegrationService.switchMaterialAtShaderBall(material);
  }

  // Utility Methods
  public get getNodeMap() {
    return this.materialXNodeService.getNodeMap;
  }

  clearCaches(): void {
    this.materialXNodeService.clearCaches();
    this.shaderIntegrationService.clearCaches();
  }
}
