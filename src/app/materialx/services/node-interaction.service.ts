// node-interaction.service.ts (Updated)
import { Injectable, inject } from '@angular/core';
import { GraphModelService } from './graph-model.service';
import { MaterialXShaderService } from '@app/materialx/services/materialx-shader.service';
import {
  GraphNode,
  InteractionState,
  NodeDefinition,
} from '@app/materialx/interfaces/materialx.types';
import { ViewportShadingService } from '@services/viewport-shading.service';
import * as THREE from 'three';
import { MaterialXNodeOperationsService } from '@app/materialx/services/graph/materialx-node-operations.service';
import { ShaderIntegrationService } from '@app/materialx/services/graph/shader-integration.service';

@Injectable({
  providedIn: 'root',
})
export class NodeInteractionService {
  private readonly graphModelService = inject(GraphModelService);
  private readonly materialXShaderService = inject(MaterialXShaderService);
  private readonly shaderIntegrationService = inject(ShaderIntegrationService);
  private readonly materialXNodeService = inject(
    MaterialXNodeOperationsService,
  );
  private readonly viewportShadingService = inject(ViewportShadingService);

  private interactionState: InteractionState = {
    isDragging: false,
    isConnecting: false,
    isPanning: false,
    dragStartX: 0,
    dragStartY: 0,
    connectionStart: null,
    hoveredNode: null,
    draggedNodes: new Set(),
  };

  public autoArrangeNodes(nodes: GraphNode[]): void {
    this.materialXNodeService.autoArrangeNodes(nodes);
  }

  createCustomNodeGraph(obj: THREE.Mesh): string | null {
    // Create a simple custom nodegraph name
    const timestamp = Date.now();
    const nodeGraphName = `NG_custom_${timestamp}`;

    const worldPos = { x: 500, y: 200 };

    const nodeId = this.graphModelService.addCustomNodeGraph(
      nodeGraphName,
      worldPos,
    );

    if (nodeId) {
      this.graphModelService.selectNode(nodeId);
    }

    return nodeId;
  }

  addNodeFromDrop(
    nodeDef: NodeDefinition,
    worldPos: { x: number; y: number },
  ): void {
    const nodeId = this.graphModelService.addNode(
      nodeDef.id,
      worldPos,
      nodeDef.name,
      nodeDef.category,
      nodeDef.type,
    );

    if (nodeId) {
      this.graphModelService.selectNode(nodeId);
    }
    this.materialXShaderService.getValidationLog();
  }

  startNodeDrag(event: MouseEvent, nodeId: string): void {
    this.interactionState.isDragging = true;
    this.interactionState.dragStartX = event.clientX;
    this.interactionState.dragStartY = event.clientY;
    this.interactionState.draggedNodes.clear();
    this.interactionState.draggedNodes.add(nodeId);
  }

  stopNodeDrag(): void {
    this.interactionState.isDragging = false;
    this.interactionState.draggedNodes.clear();
  }

  startConnection(
    nodeId: string,
    socketId: string,
    socketType: string,
    type: 'input' | 'output',
    startPos: { x: number; y: number },
  ): void {
    this.interactionState.isConnecting = true;
    this.interactionState.connectionStart = {
      nodeId,
      socketId,
      socketType,
      type,
    };
    this.interactionState.connectionPreview = {
      startX: startPos.x,
      startY: startPos.y,
      endX: startPos.x,
      endY: startPos.y,
      type: socketType,
    };
  }

  finishConnection(
    obj: THREE.Mesh,
    targetNodeId: string,
    targetSocketId: string,
    targetType: 'input' | 'output',
  ): boolean {
    if (!this.interactionState.connectionStart) return false;

    const start = this.interactionState.connectionStart;

    let fromNodeId, fromOutputId, toNodeId, toInputId;

    if (start.type === 'output' && targetType === 'input') {
      fromNodeId = start.nodeId;
      fromOutputId = start.socketId;
      toNodeId = targetNodeId;
      toInputId = targetSocketId;
    } else if (start.type === 'input' && targetType === 'output') {
      fromNodeId = targetNodeId;
      fromOutputId = targetSocketId;
      toNodeId = start.nodeId;
      toInputId = start.socketId;
    } else {
      this.cancelConnection();
      return false;
    }

    const success = this.graphModelService.addConnection(
      obj,
      fromNodeId,
      fromOutputId,
      toNodeId,
      toInputId,
    );

    this.cancelConnection();
    if (
      obj &&
      this.shaderIntegrationService.isNodeConnectedToMaterial(fromNodeId)
    ) {
      this.materialXShaderService.updateShaderForGeometry(
        obj,
        this.viewportShadingService.currentMode,
      );
    }
    return !!success;
  }

  cancelConnection(): void {
    this.interactionState.isConnecting = false;
    this.interactionState.connectionStart = null;
    this.interactionState.connectionPreview = undefined;
  }

  disconnectConnection(obj: THREE.Mesh, connectionId: string): void {
    const wasConnectedToMaterial =
      this.shaderIntegrationService.wasConnectedToMaterialBeforeDisconnect(
        connectionId,
      );
    this.graphModelService.removeConnection(obj, connectionId);
    if (obj && wasConnectedToMaterial) {
      this.materialXShaderService.updateShaderForGeometry(
        obj,
        this.viewportShadingService.currentMode,
      );
    }
  }

  deleteNode(obj: THREE.Mesh, nodeId: string): void {
    const wasConnectedToMaterial =
      this.shaderIntegrationService.isNodeConnectedToMaterial(nodeId);
    const graph = this.graphModelService.currentGraph;
    const node = graph.nodes.get(nodeId);

    if (!node) return;

    // Check if this is a material node
    const nodeMap = this.materialXNodeService.getNodeMap;
    const materialXNode = nodeMap.get(nodeId);
    const isMaterialNode = materialXNode?.getType() === 'material';

    if (isMaterialNode) {
      if (
        !confirm(
          `Delete material node "${node.name}"? This will clear any geometry assignments using this material.`,
        )
      ) {
        return;
      }
    }

    // Use the refactored removeNode method
    this.graphModelService.removeNode(obj, nodeId);

    if (obj && wasConnectedToMaterial) {
      this.materialXShaderService.updateShaderForGeometry(
        obj,
        this.viewportShadingService.currentMode,
      );
    }
  }
}
