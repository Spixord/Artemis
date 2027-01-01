import { inject, Injectable } from '@angular/core';
import { Node, NodeConnection, NodePosition, SubgraphData } from '@core/domains/node-graph/types/node-graph.types';
import { GraphCoreService } from '@core/domains/node-graph/services/graph-core.service';
import { GraphSessionService } from '@core/domains/node-graph/services/graph-session.service';
import { MaterialXWorkerClient } from '@core/domains/materialx/services/materialx-worker-client.service';
import {
    MX_TASK,
    MxCtx,
    MxGraphOp,
    MxGraphOpResult,
    MxInterfaceDto,
    MxNodeDescriptor,
    MxNodeMeta,
} from '@workers/materialx/materialx-worker.types';

@Injectable()
export class MaterialXNodeOperationsService {
    private readonly graphCoreService = inject(GraphCoreService);
    private readonly graphSessionService = inject(GraphSessionService);

    private readonly client = inject(MaterialXWorkerClient);
    private readonly nodeMeta = new Map<number, MxNodeMeta>();

    getNodeMeta(id: number): MxNodeMeta | undefined {
        return this.nodeMeta.get(id);
    }

    registerNodeMeta(id: number, meta: MxNodeMeta): void {
        this.nodeMeta.set(id, meta);
    }

    getNodeMetaInCurrentContext(id: number): MxNodeMeta | null {
        const direct = this.nodeMeta.get(id);
        if (direct) {
            return direct;
        }
        if (this.getCurrentParentNodeId() === null) {
            return null;
        }
        const gn = this.graphSessionService.currentGraph.nodes.get(id);
        return gn ? { name: gn.name, type: '', category: gn.category, kind: 'node' } : null;
    }

    private getCurrentParentNodeId(): number | null {
        const uuid = this.graphSessionService.currentObjectUuid();
        return uuid?.endsWith('_subgraph') ? Number(uuid.replace('_subgraph', '')) : null;
    }

    private ctx(): MxCtx {
        return { parentNodeId: this.getCurrentParentNodeId(), inSubgraph: this.graphSessionService.isInSubgraph };
    }

    private async runOps<T = unknown>(ops: MxGraphOp[]): Promise<T[]> {
        const r = await this.client.run<{ ops: MxGraphOp[] }, MxGraphOpResult>(
            MX_TASK.GRAPH_OP,
            { ops },
            { label: 'Edit material graph' },
        );
        r.errors.forEach((e) => e && console.error('[MaterialX]', e));
        return r.results as T[];
    }

    async addNode(
        nodeDefId: string,
        position: NodePosition,
        name: string,
        category: string,
        type: string,
    ): Promise<number> {
        const nodeId = this.graphCoreService.generateNodeId();
        const nodeName = name || `Node_${nodeId}`;
        const [d] = await this.runOps<MxNodeDescriptor | null>([
            { op: 'addNode', nodeId, nodeDefId, nodeName, category, type, ctx: this.ctx() },
        ]);
        return d ? this.commitDescriptor(nodeId, d, position) : -1;
    }

    async addCustomNodeGraph(nodeGraphName: string, position: NodePosition): Promise<number> {
        const nodeId = this.graphCoreService.generateNodeId();
        const [d] = await this.runOps<MxNodeDescriptor | null>([{ op: 'addCustomNodeGraph', nodeId, nodeGraphName }]);
        return d ? this.commitDescriptor(nodeId, d, position) : -1;
    }

    private commitDescriptor(nodeId: number, d: MxNodeDescriptor, position: NodePosition): number {
        if (d.kind === 'nodegraph') {
            d.outputs.forEach((o) => {
                if (!o.id) {
                    o.id = this.graphCoreService.generateNodeId() as any;
                }
            });
        }
        this.nodeMeta.set(nodeId, { name: d.mxName, type: d.type, category: d.category, kind: d.kind });
        this.graphSessionService.addNode({
            uuid: this.graphCoreService.generateNodeUuid(),
            nodeId,
            name: d.name,
            category: d.category,
            kind: 'material',
            nodeDefId: d.nodeDefId,
            position,
            inputs: d.inputs,
            outputs: d.outputs,
            collapsed: false,
        });
        return nodeId;
    }

    removeNode(nodeId: number): void {
        if (this.nodeMeta.delete(nodeId)) {
            void this.runOps([{ op: 'removeNode', nodeId }]);
        }
        this.graphSessionService.removeNode(nodeId);
    }

    updateNodeInputValue(nodeId: number, inputName: string, value: any, type: string): void {
        const gNode = this.graphSessionService.currentGraph.nodes.get(nodeId);
        const gInput = gNode?.inputs.find((i) => i.name === inputName);
        if (!gNode || !gInput || gInput.connected) {
            return;
        }
        const actualValue = type === 'string' ? value?.xmlValue || value : value;
        this.client.setInputValue(nodeId, inputName, type, actualValue, {
            parentNodeId: this.getCurrentParentNodeId(),
            nodeName: gNode.name,
        });
        this.graphSessionService.updateNodeInputValue(nodeId, inputName, actualValue);
    }

    async refreshNodeGraphInterfaces(nodeId: number): Promise<void> {
        const [iface] = await this.runOps<MxInterfaceDto | null>([{ op: 'readInterfaces', nodeId }]);
        const node = this.graphSessionService.currentGraph.nodes.get(nodeId);
        if (!iface || !node) {
            return;
        }

        const inIds = new Map(node.inputs.map((i) => [i.name, i.id] as const));
        const outIds = new Map(node.outputs.map((o) => [o.name, o.id] as const));

        node.inputs = iface.inputs.map((i) => ({
            id: inIds.get(i.name) ?? `${i.name}-${i.type}`,
            name: i.name,
            type: i.type,
            value: i.value,
            connected: false,
            attributes: i.attributes,
        }));
        node.outputs = iface.outputs.map((o) => ({
            id: outIds.get(o.name) || `${o.name}-${o.type}`,
            name: o.name,
            type: o.type,
            connections: [],
            attributes: o.attributes,
        }));

        const conns = Array.from(this.graphSessionService.currentGraph.connections.values());
        node.outputs.forEach((output) => {
            output.connections = conns
                .filter((c) => c.fromNodeId === nodeId && c.fromOutputId === output.id)
                .map((c) => c.toInputId);
        });
        node.inputs.forEach((input) => {
            const c = conns.find((x) => x.toNodeId === nodeId && x.toInputId === input.id);
            if (c) {
                input.connected = true;
                input.connectionId = c.connectionId;
            }
        });
    }

    autoArrangeNodes(nodes: Node[]): void {
        if (nodes.length === 0) {
            return;
        }

        const HORIZONTAL_SPACING = 500;
        const VERTICAL_SPACING = 500;
        const MARGIN = 100;

        const outgoing = new Map<number, number[]>();
        const incoming = new Map<number, number[]>();
        const inDegree = new Map<number, number>();

        nodes.forEach((node) => {
            outgoing.set(node.nodeId, []);
            incoming.set(node.nodeId, []);
            inDegree.set(node.nodeId, 0);
        });

        const connections = this.graphSessionService.currentGraph.connections;
        connections.forEach((conn) => {
            if (nodes.some((n) => n.nodeId === conn.fromNodeId) && nodes.some((n) => n.nodeId === conn.toNodeId)) {
                outgoing.get(conn.fromNodeId)!.push(conn.toNodeId);
                incoming.get(conn.toNodeId)!.push(conn.fromNodeId);
                inDegree.set(conn.toNodeId, inDegree.get(conn.toNodeId)! + 1);
            }
        });

        const sourceNodes = nodes.filter((node) => inDegree.get(node.nodeId) === 0);
        const nodeLevels = new Map<number, number>();
        const processedPaths = new Set<string>();

        sourceNodes.forEach((source) => {
            this.traceFlowPaths(source.nodeId, 0, outgoing, nodeLevels, processedPaths);
        });

        nodes.forEach((node) => {
            if (!nodeLevels.has(node.nodeId)) {
                nodeLevels.set(node.nodeId, 0);
            }
        });
        const levelGroups = new Map<number, number[]>();
        const maxLevel = Math.max(...Array.from(nodeLevels.values()));

        for (let level = 0; level <= maxLevel; level++) {
            levelGroups.set(level, []);
        }

        nodeLevels.forEach((level, nodeId) => {
            levelGroups.get(level)!.push(nodeId);
        });

        levelGroups.forEach((nodeIds, level) => {
            nodeIds.sort((a, b) => {
                const aPrevConnections = incoming
                    .get(a)!
                    .filter((sourceId) => nodeLevels.get(sourceId)! < level).length;
                const bPrevConnections = incoming
                    .get(b)!
                    .filter((sourceId) => nodeLevels.get(sourceId)! < level).length;

                if (aPrevConnections !== bPrevConnections) {
                    return bPrevConnections - aPrevConnections;
                }

                const aNextConnections = outgoing
                    .get(a)!
                    .filter((targetId) => nodeLevels.get(targetId)! > level).length;
                const bNextConnections = outgoing
                    .get(b)!
                    .filter((targetId) => nodeLevels.get(targetId)! > level).length;

                return bNextConnections - aNextConnections;
            });
        });

        levelGroups.forEach((nodeIds, level) => {
            const x = MARGIN + level * HORIZONTAL_SPACING;
            const totalHeight = (nodeIds.length - 1) * VERTICAL_SPACING;
            const startY = MARGIN + Math.max(50, (800 - totalHeight) / 2);

            nodeIds.forEach((nodeId, index) => {
                const y = startY + index * VERTICAL_SPACING;
                const node = nodes.find((n) => n.nodeId === nodeId)!;

                node.position = { x, y };
                this.graphSessionService.updateNodePosition(node.nodeId, node.position);
            });
        });
    }

    private traceFlowPaths(
        nodeId: number,
        currentLevel: number,
        outgoing: Map<number, number[]>,
        nodeLevels: Map<number, number>,
        processedPaths: Set<string>,
    ): void {
        const existingLevel = nodeLevels.get(nodeId) || 0;
        nodeLevels.set(nodeId, Math.max(existingLevel, currentLevel));

        const pathKey = `${nodeId}-${currentLevel}`;
        if (processedPaths.has(pathKey)) {
            return;
        }
        processedPaths.add(pathKey);

        const children = outgoing.get(nodeId) || [];
        children.forEach((childId) => {
            this.traceFlowPaths(childId, currentLevel + 1, outgoing, nodeLevels, processedPaths);
        });
    }

    async getSubgraphNodes(nodeId: number): Promise<SubgraphData> {
        const [raw] = await this.runOps<SubgraphData | null>([{ op: 'readSubgraph', nodeId }]);
        if (!raw) {
            return { nodes: [], connections: [] };
        }

        const idMap = new Map<number, number>();
        const uuidMap = new Map<string, string>();
        raw.nodes.forEach((n) => {
            const id = this.graphCoreService.generateNodeId();
            const uuid = this.graphCoreService.generateNodeUuid();
            idMap.set(n.nodeId, id);
            uuidMap.set(n.uuid, uuid);
            n.nodeId = id;
            n.uuid = uuid;
        });

        const connIdMap = new Map<number, number>();
        raw.connections.forEach((c) => {
            const id = this.graphCoreService.generateConnectionId();
            connIdMap.set(c.connectionId, id);
            c.connectionId = id;
            c.uuid = this.graphCoreService.generateConnectionUuid();
            c.fromNodeId = idMap.get(c.fromNodeId)!;
            c.toNodeId = idMap.get(c.toNodeId)!;
            c.fromNodeUuid = uuidMap.get(c.fromNodeUuid)!;
            c.toNodeUuid = uuidMap.get(c.toNodeUuid)!;
        });
        raw.nodes.forEach((n) =>
            n.inputs.forEach((i) => {
                if (i.connectionId != null) {
                    i.connectionId = connIdMap.get(i.connectionId)!;
                }
            }),
        );

        setTimeout(() => this.autoArrangeNodes(raw.nodes), 100);
        return raw;
    }

    clearCaches(): void {
        this.nodeMeta.clear();
        void this.runOps([{ op: 'clearElements' }]);
    }
}
