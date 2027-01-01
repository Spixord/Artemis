import { inject, Injectable } from '@angular/core';
import { IConnectionHandler } from '@core/domains/node-graph/interfaces/connection-handler.interface';
import { Node, NodeInput, NodeOutput } from '@core/domains/node-graph/types/node-graph.types';
import { MaterialXNodeOperationsService } from './graph/materialx-node-operations.service';
import { ShaderIntegrationService } from './graph/shader-integration.service';
import { MaterialXWorkerClient } from '@core/domains/materialx/services/materialx-worker-client.service';
import { MX_TASK, MxGraphOp, MxGraphOpResult } from '@workers/materialx/materialx-worker.types';

@Injectable()
export class MaterialXConnectionHandlerService implements IConnectionHandler {
    private readonly materialXNodeService = inject(MaterialXNodeOperationsService);
    private readonly shaderIntegrationService = inject(ShaderIntegrationService);
    private readonly client = inject(MaterialXWorkerClient);

    onConnect(fromNode: Node, fromOutput: NodeOutput, toNode: Node, toInput: NodeInput): boolean {
        if (
            !this.materialXNodeService.getNodeMeta(fromNode.nodeId) ||
            !this.materialXNodeService.getNodeMeta(toNode.nodeId)
        ) {
            return true;
        }

        const kind =
            fromNode.category === 'input' && toInput.name
                ? 'interface'
                : toNode.category === 'output'
                  ? 'output'
                  : fromNode.category === 'nodegraph'
                    ? 'nodegraph'
                    : 'node';

        this.send(
            {
                op: 'connect',
                kind,
                fromNodeId: fromNode.nodeId,
                fromNodeName: fromNode.name,
                fromOutputName: fromOutput.name,
                toNodeId: toNode.nodeId,
                toInputName: toInput.name,
            },
            'Connect',
        );
        return true;
    }

    onDisconnect(toNode: Node, toInput: NodeInput): void {
        if (!this.materialXNodeService.getNodeMeta(toNode.nodeId)) {
            return;
        }

        this.send(
            {
                op: 'disconnect',
                toNodeId: toNode.nodeId,
                toInputName: toInput.name,
                restoreValue: toInput.value,
                type: toInput.type,
            },
            'Disconnect',
        );
    }

    private send(op: MxGraphOp, label: string): void {
        this.shaderIntegrationService.invalidateConnectivityCache();
        this.client
            .run<{ ops: MxGraphOp[] }, MxGraphOpResult>(MX_TASK.GRAPH_OP, { ops: [op] }, { label })
            .then((r) => {
                if (r.errors[0]) {
                    console.error(`MaterialX ${label} failed:`, r.errors[0]);
                }
                this.shaderIntegrationService.invalidateConnectivityCache();
            })
            .catch((e) => console.error(`MaterialX ${label} failed:`, e));
    }
}
