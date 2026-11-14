import { inject, Injectable } from '@angular/core';
import { Node, NodeGraph, NodePosition } from '@core/domains/node-graph/types/node-graph.types';
import { MaterialXShaderService } from '@core/domains/materialx/services/materialx-shader.service';
import { ViewportShadingService } from '@services/viewport-shading.service';
import * as THREE from 'three/webgpu';
import { GraphCoreService } from '@core/domains/node-graph/services/graph-core.service';
import { MaterialXNodeOperationsService } from '@core/domains/materialx/services/graph/materialx-node-operations.service';
import { MaterialAssignmentService } from '@core/domains/materialx/services/graph/material-assignment.service';
import { ShaderIntegrationService } from '@core/domains/materialx/services/graph/shader-integration.service';
import { ObjectSelectionService } from '@services/selection/object-selection.service';
import { ConnectionCoreService } from '@core/domains/node-graph/services/connection-core.service';
import { GraphSessionService } from '@core/domains/node-graph/services/graph-session.service';
import { MaterialXWorkerClient } from '@core/domains/materialx/services/materialx-worker-client.service';
import { MX_TASK, MxExportRequest, MxImportResult } from '@workers/materialx/materialx-worker.types';

@Injectable()
export class GraphModelService {
    private readonly graphCoreService = inject(GraphCoreService);
    private readonly graphSessionService = inject(GraphSessionService);
    private readonly materialXNodeService = inject(MaterialXNodeOperationsService);
    private readonly connectionCoreService = inject(ConnectionCoreService);
    private readonly materialAssignmentService = inject(MaterialAssignmentService);
    private readonly shaderIntegrationService = inject(ShaderIntegrationService);
    private readonly materialXShaderService = inject(MaterialXShaderService);
    private readonly objectSelectionService = inject(ObjectSelectionService);
    private readonly client = inject(MaterialXWorkerClient);
    private readonly viewportShadingService = inject(ViewportShadingService);

    get currentGraph(): NodeGraph {
        return this.graphSessionService.currentGraph;
    }

    get currentObjectUuid(): string | null {
        return this.graphSessionService.currentObjectUuid();
    }

    switchToObjectGraph(objectUuid: string): boolean {
        if (this.currentObjectUuid === objectUuid) {
            return false;
        }

        this.graphSessionService.switchToObjectGraph(objectUuid);
        this.shaderIntegrationService.invalidateConnectivityCache();

        return true;
    }

    clearObjectGraph(): void {
        this.graphSessionService.clearObjectGraph();
    }

    addNode(nodeDefId: string, position: NodePosition, name: string, category: string, type: string): Promise<number> {
        return this.materialXNodeService.addNode(nodeDefId, position, name, category, type);
    }

    removeNode(nodeId: number): void {
        const graph = this.currentGraph;

        this.materialAssignmentService.clearNodeAssignments(nodeId);

        const connectionsToRemove: number[] = [];
        graph.connections.forEach((conn, connId) => {
            if (conn.fromNodeId === nodeId || conn.toNodeId === nodeId) {
                connectionsToRemove.push(connId);
            }
        });

        connectionsToRemove.forEach((connId) => this.removeConnection(connId));

        this.materialXNodeService.removeNode(nodeId);

        this.shaderIntegrationService.invalidateMaterialNodeCache(nodeId);
        this.shaderIntegrationService.invalidateUniformCache(nodeId);
    }

    updateNodePosition(nodeId: number, position: NodePosition): void {
        this.graphSessionService.updateNodePosition(nodeId, position);
    }

    selectNode(nodeId: number, addToSelection = false): void {
        this.graphSessionService.selectNode(nodeId, addToSelection);
    }

    addConnection(fromNodeId: number, fromOutputId: string, toNodeId: number, toInputId: string): number | null {
        const connectionId = this.connectionCoreService.addConnection(fromNodeId, fromOutputId, toNodeId, toInputId);

        if (connectionId) {
            const obj = this.objectSelectionService.getLastSelectedObject() as THREE.Mesh;

            if (obj) {
                const toNode = this.currentGraph.nodes.get(toNodeId);
                const toInput = toNode?.inputs.find((i) => i.id === toInputId);
                const meta = this.materialXNodeService.getNodeMeta(toNodeId);

                if (meta?.type === 'material' && toInput?.name === 'surfaceshader') {
                    const [assignName, geomName] = this.materialAssignmentService.createAssignNameAndGeomName(obj);
                    void this.materialAssignmentService.assignMaterialToGeometry(obj, assignName, geomName, toNodeId);
                }
            }
        }

        return connectionId;
    }

    removeConnection(connectionId: number): void {
        const graph = this.currentGraph;
        const connection = graph.connections.get(connectionId);

        if (connection) {
            const obj = this.objectSelectionService.getLastSelectedObject() as THREE.Mesh;
            const meta = this.materialXNodeService.getNodeMeta(connection.toNodeId);
            const toNode = graph.nodes.get(connection.toNodeId);
            const toInput = toNode?.inputs.find((i) => i.id === connection.toInputId);

            if (meta?.type === 'material' && obj) {
                const assignedGeometry = Array.from(
                    this.materialAssignmentService.getMaterialAssignments.entries(),
                ).find(([, materialNodeId]) => materialNodeId === connection.toNodeId);

                if (assignedGeometry) {
                    const [assignName, geomName] = this.materialAssignmentService.createAssignNameAndGeomName(obj);

                    if (toInput && toInput.name === 'surfaceshader') {
                        void this.materialAssignmentService.assignMaterialToGeometry(obj, assignName, geomName, -1);
                    } else if (
                        toInput &&
                        (toInput.name === 'displacementshader' || toInput.name === 'backsurfaceshader')
                    ) {
                        void this.materialXShaderService.updateShaderForGeometry(
                            obj,
                            this.viewportShadingService.currentMode(),
                        );
                    }
                }
            }
        }

        this.connectionCoreService.removeConnection(connectionId);
    }

    canConnect(fromNodeId: number, fromOutputId: string, toNodeId: number, toInputId: string): boolean {
        return this.connectionCoreService.canConnect(fromNodeId, fromOutputId, toNodeId, toInputId);
    }

    assignMaterialToGeometry(
        obj: THREE.Mesh,
        assignName: string,
        geomName: string,
        materialNodeId: number,
    ): Promise<void> {
        return this.materialAssignmentService.assignMaterialToGeometry(obj, assignName, geomName, materialNodeId);
    }

    createAssignNameAndGeomName(obj: THREE.Mesh): [string, string] {
        return this.materialAssignmentService.createAssignNameAndGeomName(obj);
    }

    createShaderBallProxy(): any {
        return this.materialAssignmentService.createShaderBallProxy();
    }

    isNodeAssignedToGeometry(nodeId: number): boolean {
        return this.materialAssignmentService.isNodeAssignedToGeometry(nodeId);
    }

    async createCustomNodeGraph(obj: THREE.Mesh): Promise<number | null> {
        const nodeGraphName = `NG_custom_${Date.now()}`;
        const nodeId = await this.addCustomNodeGraph(nodeGraphName, { x: 500, y: 200 });

        if (nodeId > 0) {
            this.selectNode(nodeId);
        }

        return nodeId;
    }

    addCustomNodeGraph(nodeGraphName: string, position: NodePosition): Promise<number> {
        return this.materialXNodeService.addCustomNodeGraph(nodeGraphName, position);
    }

    async enterSubgraph(nodeId: number): Promise<boolean> {
        const success = this.graphSessionService.enterSubgraph(nodeId);
        if (!success) {
            return false;
        }

        const uuidAtEntry = this.currentObjectUuid;
        const subgraphData = await this.materialXNodeService.getSubgraphNodes(nodeId);
        if (this.currentObjectUuid === uuidAtEntry) {
            this.graphSessionService.populateSubgraph(subgraphData.nodes, subgraphData.connections);
        }
        return true;
    }

    exitSubgraph(): boolean {
        const subgraphId = this.currentObjectUuid;
        const success = this.graphSessionService.exitSubgraph();

        if (success && subgraphId && subgraphId.endsWith('_subgraph')) {
            void this.materialXNodeService.refreshNodeGraphInterfaces(Number(subgraphId.replace('_subgraph', '')));
        }

        return success;
    }

    get isInSubgraph(): boolean {
        return this.graphSessionService.isInSubgraph;
    }

    updateUniformValueDirectly(
        obj: THREE.Mesh,
        nodeId: number,
        inputName: string,
        value: any,
        inputType: string,
    ): void {
        this.shaderIntegrationService.updateUniformValueDirectly(obj, nodeId, inputName, value, inputType);
    }

    async exportMaterialXDocument(exportAll = false): Promise<void> {
        const uuid = this.currentObjectUuid;
        if (!exportAll && !uuid) {
            console.error('No current object graph selected');
            return;
        }

        const scope: MxExportRequest['scope'] = uuid?.endsWith('_subgraph')
            ? { kind: 'subgraph', parentNodeId: Number(uuid.replace('_subgraph', '')) }
            : {
                  kind: 'graph',
                  nodeIds: Array.from(this.currentGraph.nodes.values()).map((n) => n.nodeId),
                  currentObjectUuid: uuid ?? '',
              };

        const { xml } = await this.client.run<MxExportRequest, { xml: string }>(
            MX_TASK.EXPORT,
            { exportAll, scope },
            { label: 'Exporting MaterialX' },
        );

        const blob = new Blob([xml], { type: 'application/xml' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `${this.currentGraph.name.replace(/[^a-zA-Z0-9]/g, '_')}_${Date.now()}.mtlx`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
    }

    async importMaterialXToCurrentGraph(xmlContent: string): Promise<void> {
        if (!this.currentObjectUuid) {
            console.error('No current object graph selected');
            return;
        }

        try {
            Array.from(this.currentGraph.nodes.keys()).forEach((id) => this.removeNode(id));

            const res = await this.client.run<{ xml: string }, MxImportResult>(
                MX_TASK.IMPORT,
                { xml: xmlContent },
                { label: 'Importing MaterialX' },
            );

            const ids: Record<string, number> = {};
            res.descriptors.forEach((d) => {
                const nodeId = this.graphCoreService.generateNodeId();
                ids[d.importName] = nodeId;
                this.materialXNodeService.registerNodeMeta(nodeId, {
                    name: d.mxName,
                    type: d.type,
                    category: d.category,
                    kind: d.kind,
                });
                this.graphSessionService.addNode({
                    uuid: this.graphCoreService.generateNodeUuid(),
                    nodeId,
                    name: d.name,
                    category: d.category,
                    nodeDefId: d.nodeDefId,
                    kind: 'material',
                    position: { x: 100, y: 100 },
                    inputs: d.inputs,
                    outputs: d.outputs,
                });
            });

            await this.client.run(MX_TASK.BIND_IDS, { ids }, { label: 'Binding nodes' });

            const graph = this.graphSessionService.currentGraph;
            res.connections.forEach((c) => {
                const fromId = ids[c.fromName];
                const toId = ids[c.toName];
                if (!fromId || !toId) {
                    return;
                }
                const so = graph.nodes.get(fromId)?.outputs.find((o) => o.name === c.outputName);
                const ti = graph.nodes.get(toId)?.inputs.find((i) => i.name === c.inputName);
                if (so && ti) {
                    this.addConnection(fromId, so.id, toId, ti.id);
                }
            });

            const firstMaterialNodeId = res.firstMaterialName ? ids[res.firstMaterialName] : null;
            const currentMesh = this.objectSelectionService.getLastSelectedObject() as THREE.Mesh;
            if (firstMaterialNodeId && currentMesh) {
                const [assignName, geomName] = this.materialAssignmentService.createAssignNameAndGeomName(currentMesh);
                if (assignName && geomName) {
                    await this.materialAssignmentService.assignMaterialToGeometry(
                        currentMesh,
                        assignName,
                        geomName,
                        firstMaterialNodeId,
                    );
                }
            }

            setTimeout(() => {
                this.materialXNodeService.autoArrangeNodes(Array.from(this.currentGraph.nodes.values()));
            }, 100);
        } catch (error) {
            console.error('Failed to import MaterialX:', error);
        }
    }

    clearCaches(): void {
        this.materialXNodeService.clearCaches();
        this.shaderIntegrationService.clearCaches();
    }
}
