// connection-operations.service.ts
import { inject, Injectable } from '@angular/core';
import { NodeConnection } from '@app/materialx/interfaces/materialx.types';
import { GraphCoreService } from './graph-core.service';
import { MaterialXNodeOperationsService } from './materialx-node-operations.service';
import { ShaderIntegrationService } from '@app/materialx/services/graph/shader-integration.service';
import { MaterialXShaderService } from '@app/materialx/services/materialx-shader.service';

@Injectable({
  providedIn: 'root',
})
export class ConnectionOperationsService {
  private readonly graphCoreService = inject(GraphCoreService);
  private readonly materialXShaderService = inject(MaterialXShaderService);
  private readonly shaderIntegrationService = inject(ShaderIntegrationService);
  private readonly materialXNodeService = inject(
    MaterialXNodeOperationsService,
  );

  addConnection(
    fromNodeId: string,
    fromOutputId: string,
    toNodeId: string,
    toInputId: string,
  ): string | null {
    if (!this.canConnect(fromNodeId, fromOutputId, toNodeId, toInputId)) {
      return null;
    }

    const graph = this.graphCoreService.currentGraph;
    const connectionId = this.graphCoreService.generateConnectionId();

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

    const nodeMap = this.materialXNodeService.getNodeMap;
    const fromMaterialXNode = nodeMap.get(fromNodeId);
    const toMaterialXNode = nodeMap.get(toNodeId);

    if (fromMaterialXNode && toMaterialXNode) {
      try {
        if (fromNode.category === 'input' && toInput.name) {
          toMaterialXNode
            .getInput(toInput.name)
            .setConnectedInterfaceName(fromNode.name);
        } else if (toNode.category === 'output') {
          toMaterialXNode.setConnectedNode(fromMaterialXNode);
        } else if (fromNode.category === 'nodegraph') {
          toMaterialXNode.setConnectedOutput(
            toInput.name,
            fromMaterialXNode.getOutput(fromOutput.name),
          );
          if (fromMaterialXNode.getOutputs().length === 1) {
            const inputElement = toMaterialXNode.getInput(toInput.name);
            inputElement.removeAttribute('output');
          }
        } else {
          toMaterialXNode.setConnectedNode(toInput.name, fromMaterialXNode);
        }
      } catch (error) {
        console.error('Failed to create MaterialX connection:', error);
        return null;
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

    // Update node states
    fromOutput.connections.push(toInputId);
    toInput.connected = true;
    toInput.connectionId = connectionId;

    this.graphCoreService.addConnection(connection);
    this.shaderIntegrationService.invalidateConnectivityCache();
    this.materialXShaderService.getValidationLog();
    return connectionId;
  }

  removeConnection(connectionId: string): void {
    const graph = this.graphCoreService.currentGraph;
    const connection = graph.connections.get(connectionId);

    if (!connection) return;

    const fromNode = graph.nodes.get(connection.fromNodeId);
    const toNode = graph.nodes.get(connection.toNodeId);

    if (fromNode && toNode) {
      const nodeMap = this.materialXNodeService.getNodeMap;
      const toMaterialXNode = nodeMap.get(connection.toNodeId);
      const toInput = toNode.inputs.find((i) => i.id === connection.toInputId);

      if (toMaterialXNode && toInput) {
        try {
          // Store the current UI value before disconnecting
          const currentUIValue = toInput.value;

          const inputNode = toMaterialXNode.getInput(toInput.name);
          if (inputNode) {
            inputNode.setConnectedNode(null);
          }

          // Restore the last manually-set value
          if (currentUIValue !== undefined && currentUIValue !== null) {
            this.materialXNodeService['setValue'](
              toMaterialXNode,
              toInput.type,
              toInput.name,
              'input',
              currentUIValue,
              null,
            );
          }
        } catch (error) {
          console.error('Failed to remove MaterialX connection:', error);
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

    this.graphCoreService.removeConnection(connectionId);
    this.shaderIntegrationService.invalidateConnectivityCache();
    this.materialXShaderService.getValidationLog();
  }

  canConnect(
    fromNodeId: string,
    fromOutputId: string,
    toNodeId: string,
    toInputId: string,
  ): boolean {
    // Prevent self-connection
    if (fromNodeId === toNodeId) return false;

    const graph = this.graphCoreService.currentGraph;
    const fromNode = graph.nodes.get(fromNodeId);
    const toNode = graph.nodes.get(toNodeId);

    if (!fromNode || !toNode) return false;

    const fromOutput = fromNode.outputs.find((o) => o.id === fromOutputId);
    const toInput = toNode.inputs.find((i) => i.id === toInputId);

    if (!fromOutput || !toInput) return false;

    // Type compatibility check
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
    const compatibilityMap: Record<string, string[]> = {
      float: ['color3', 'vector3'],
      color3: ['vector3'],
      vector3: ['color3'],
    };

    return compatibilityMap[fromType]?.includes(toType) || false;
  }

  private wouldCreateCycle(fromNodeId: string, toNodeId: string): boolean {
    const visited = new Set<string>();
    const queue = [toNodeId];
    const graph = this.graphCoreService.currentGraph;

    while (queue.length > 0) {
      const currentNodeId = queue.shift()!;

      if (currentNodeId === fromNodeId) return true;
      if (visited.has(currentNodeId)) continue;

      visited.add(currentNodeId);

      graph.connections.forEach((conn) => {
        if (conn.fromNodeId === currentNodeId) {
          queue.push(conn.toNodeId);
        }
      });
    }

    return false;
  }
}
