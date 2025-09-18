import { Injectable, inject } from '@angular/core';
import { GraphModelService } from './graph-model.service';
import { CommandService, RemoveNodeCommand } from './command.service';
import { MaterialXShaderService } from '@app/materialx/services/materialx-shader.service';
import {
  InteractionState,
  NodeDefinition,
} from '@app/materialx/interfaces/materialx.types';
import { ViewportShadingService } from '@services/viewport-shading.service';

@Injectable({
  providedIn: 'root',
})
export class NodeInteractionService {
  private readonly graphModelService = inject(GraphModelService);
  private readonly commandService = inject(CommandService);
  private readonly materialXShaderService = inject(MaterialXShaderService);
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

  addNodeFromDrop(
    nodeDef: NodeDefinition,
    worldPos: { x: number; y: number },
  ): void {
    // The worldPos is already calculated in the component, so we can use it directly
    const nodeId = this.graphModelService.addNode(
      nodeDef.id,
      worldPos,
      nodeDef.name,
    );

    if (nodeId) {
      // Optionally select the newly created node
      this.graphModelService.selectNode(nodeId);
    }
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
    targetNodeId: string,
    targetSocketId: string,
    targetType: 'input' | 'output',
  ): boolean {
    if (!this.interactionState.connectionStart) return false;

    const start = this.interactionState.connectionStart;

    // Determine connection direction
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
      fromNodeId,
      fromOutputId,
      toNodeId,
      toInputId,
    );

    this.cancelConnection();
    const uuid = this.graphModelService.getCurrentObjectUuid;
    if (uuid) {
      const attribute = this.graphModelService.createAssignNameAndGeomName();
      this.materialXShaderService.updateShaderForGeometry(
        attribute[0],
        uuid,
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

  disconnectConnection(connectionId: string): void {
    this.graphModelService.removeConnection(connectionId);
    const uuid = this.graphModelService.getCurrentObjectUuid;
    if (uuid) {
      const attribute = this.graphModelService.createAssignNameAndGeomName();
      this.materialXShaderService.updateShaderForGeometry(
        attribute[0],
        uuid,
        this.viewportShadingService.currentMode,
      );
    }
  }

  deleteNode(nodeId: string): void {
    const graph = this.graphModelService.currentGraph;
    const node = graph.nodes.get(nodeId);

    if (!node) return;

    // Check if this is a material node
    const materialXNode = this.graphModelService.getNodeMap?.get(nodeId);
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

    // Use the existing removeNode command
    const command = new RemoveNodeCommand(this.graphModelService, nodeId);
    this.commandService.executeCommand(command);
    const uuid = this.graphModelService.getCurrentObjectUuid;
    if (uuid) {
      const attribute = this.graphModelService.getMaterialRequiredAttributes();
      if (attribute[0]) {
        this.materialXShaderService.updateShaderForGeometry(
          attribute[0],
          uuid,
          this.viewportShadingService.currentMode,
        );
      }
    }
  }
}
