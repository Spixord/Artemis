import { inject, Injectable } from '@angular/core';
import { IConnectionHandler } from '@core/domains/node-graph/interfaces/connection-handler.interface';
import { GraphNode, NodeInput, NodeOutput } from '@core/domains/node-graph/types/node-graph.types';
import { MaterialXNodeOperationsService } from './graph/materialx-node-operations.service';
import { ShaderIntegrationService } from './graph/shader-integration.service';

@Injectable()
export class MaterialXConnectionHandlerService implements IConnectionHandler {
    private readonly materialXNodeService = inject(MaterialXNodeOperationsService);
    private readonly shaderIntegrationService = inject(ShaderIntegrationService);

    onConnect(fromNode: GraphNode, fromOutput: NodeOutput, toNode: GraphNode, toInput: NodeInput): boolean {
        const nodeMap = this.materialXNodeService.getNodeMap;
        const fromMaterialXNode = nodeMap.get(fromNode.nodeId);
        const toMaterialXNode = nodeMap.get(toNode.nodeId);

        if (!fromMaterialXNode || !toMaterialXNode) {
            return true; // Allow connection even if MaterialX nodes don't exist (generic mode)
        }

        try {
            if (fromNode.category === 'input' && toInput.name) {
                // Input node connection
                toMaterialXNode.getInput(toInput.name).setConnectedInterfaceName(fromNode.name);
            } else if (toNode.category === 'output') {
                // Output node connection
                toMaterialXNode.setConnectedNode(fromMaterialXNode);
            } else if (fromNode.category === 'nodegraph') {
                // NodeGraph output connection
                toMaterialXNode.setConnectedOutput(toInput.name, fromMaterialXNode.getOutput(fromOutput.name));
                if (fromMaterialXNode.getOutputs().length === 1) {
                    const inputElement = toMaterialXNode.getInput(toInput.name);
                    inputElement.removeAttribute('output');
                }
            } else {
                // Standard node connection
                toMaterialXNode.setConnectedNode(toInput.name, fromMaterialXNode);
            }

            this.shaderIntegrationService.invalidateConnectivityCache();
            return true;
        } catch (error) {
            console.error('Failed to create MaterialX connection:', error);
            return false;
        }
    }

    onDisconnect(toNode: GraphNode, toInput: NodeInput): void {
        const nodeMap = this.materialXNodeService.getNodeMap;
        const toMaterialXNode = nodeMap.get(toNode.nodeId);

        if (!toMaterialXNode) {
            return;
        }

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

            this.shaderIntegrationService.invalidateConnectivityCache();
        } catch (error) {
            console.error('Failed to remove MaterialX connection:', error);
        }
    }
}
