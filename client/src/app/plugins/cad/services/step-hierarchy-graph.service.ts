import { inject, Injectable } from '@angular/core';

import { GraphCoreService } from '@core/domains/node-graph/services/graph-core.service';
import {
    DataRef,
    Node,
    NodeConnection,
    NodeGraphDomain,
    NodePosition,
    WasmNodeDef,
} from '@core/domains/node-graph/types/node-graph.types';
import { StepImportMeta, StepPartMeta } from '@app/plugins/cad/types/step-import.types';
import { decomposeStepTransform, isIdentityTransform } from '@app/plugins/cad/utils/step-transform.util';

/** Must match `display_name` of the StepPart declaration in the CAD plugin. */
const STEP_PART_NODE_LABEL = 'Step Part';

/** `dataRefs` key under which the root owner references the stored source file. */
export const STEP_SOURCE_REF_KEY = 'source';
const TRANSFORM_NODE_LABEL = 'Transform';

type ImportContext = {
    sourceId: string;
    partDef: WasmNodeDef;
    transformDef: WasmNodeDef;
    childrenByParent: Map<number, StepPartMeta[]>;
};

@Injectable({
    providedIn: 'root',
})
export class StepHierarchyGraphService {
    private readonly graphCoreService = inject(GraphCoreService);

    private readonly DOMAIN: NodeGraphDomain = 'Geometry';

    /**
     * Materializes a previewed STEP file as a procedural graph in the global
     * Geometry graph. The file becomes a subgraph owner, assemblies become nested
     * owners (one scene collection each) and every geometry part becomes a
     * `Step Part` node that references the plugin session by (importId, partId).
     *
     * Returns the node ID of the root owner.
     */
    materialize(sourceId: string, meta: StepImportMeta, sourceRef: DataRef): number {
        const partDef = this.graphCoreService.findNodeDefByName(this.DOMAIN, STEP_PART_NODE_LABEL);
        const transformDef = this.graphCoreService.findNodeDefByName(this.DOMAIN, TRANSFORM_NODE_LABEL);

        if (!partDef) {
            throw new Error(`[StepHierarchyGraphService] Node "${STEP_PART_NODE_LABEL}" is not registered`);
        }
        if (!transformDef) {
            throw new Error(`[StepHierarchyGraphService] Node "${TRANSFORM_NODE_LABEL}" is not registered`);
        }

        const rootGraphId = this.graphCoreService.GLOBAL_GEOMETRY_ID;
        const rootGraph = this.graphCoreService.getGraphForObject(this.DOMAIN, rootGraphId);

        if (!rootGraph) {
            throw new Error('[StepHierarchyGraphService] Global Geometry graph not found');
        }

        // Validates before anything is written to the graph.
        const childrenByParent = this.indexChildren(meta);

        const root = this.createOwner(
            meta.file_name || 'STEP Import',
            { x: 80, y: 80 + rootGraph.nodes.size * 160 },
            { [STEP_SOURCE_REF_KEY]: sourceRef },
        );

        this.graphCoreService.addNodeToGraph(this.DOMAIN, rootGraphId, root);
        this.populate(root, rootGraphId, 0, { sourceId, partDef, transformDef, childrenByParent });

        return root.nodeId;
    }

    private populate(owner: Node, parentGraphId: string, partId: number, ctx: ImportContext): void {
        const graphId = owner.subgraphId!;

        const graph = this.graphCoreService.ensureGraph(
            this.DOMAIN,
            graphId,
            `Subgraph - ${owner.name}`,
            parentGraphId,
            owner.uuid,
        );

        const nodes = new Map(graph.nodes);
        const connections = new Map(graph.connections);
        const owners: { owner: Node; partId: number }[] = [];

        (ctx.childrenByParent.get(partId) ?? []).forEach((part, index) => {
            const name = part.name || `STEP Part ${part.id}`;
            const position = { x: 80, y: 80 + index * 160 };

            if (part.is_assembly || !part.has_geometry) {
                const child = this.createOwner(name, position);

                nodes.set(child.nodeId, child);
                owners.push({ owner: child, partId: part.id });
                return;
            }

            const partNode = this.createPartNode(ctx, part, name, position);
            nodes.set(partNode.nodeId, partNode);

            const transformNode = this.createTransformNode(ctx, part, name, {
                x: position.x + 320,
                y: position.y,
            });

            if (transformNode) {
                nodes.set(transformNode.nodeId, transformNode);

                const connection = this.createConnection(
                    partNode,
                    'object', // Step Part output name
                    transformNode,
                    'Object', // Transform input name
                );

                connections.set(connection.connectionId, connection);
            }
        });

        this.graphCoreService.commitGraph(this.DOMAIN, graphId, {
            ...graph,
            nodes,
            connections,
        });

        for (const child of owners) {
            this.populate(child.owner, graphId, child.partId, ctx);
        }
    }

    private createOwner(name: string, position: NodePosition, dataRefs?: Record<string, DataRef>): Node {
        const uuid = this.graphCoreService.generateNodeUuid();

        return {
            uuid,
            nodeId: this.graphCoreService.generateNodeId(),
            nodeDefId: '0',
            name,
            category: 'nodegraph',
            kind: 'collection',
            position,
            inputs: [],
            outputs: [],
            subgraphId: `${uuid}_subgraph`,
            collapsed: false,
            attributes: {},
            dataRefs,
        };
    }

    private createPartNode(ctx: ImportContext, part: StepPartMeta, name: string, position: NodePosition): Node {
        const node = this.graphCoreService.createNode(this.DOMAIN, ctx.partDef.id, position, {}, 'object');

        node.name = name;

        this.setInput(node, 'source', ctx.sourceId);
        this.setInput(node, 'part_id', part.id);

        return node;
    }

    private createTransformNode(
        ctx: ImportContext,
        part: StepPartMeta,
        name: string,
        position: NodePosition,
    ): Node | null {
        const t = decomposeStepTransform(part.world_transform);

        if (isIdentityTransform(t)) {
            return null; // nothing to apply, keep the graph clean
        }

        const node = this.graphCoreService.createNode(this.DOMAIN, ctx.transformDef.id, position, {}, 'object');

        node.name = `${name} Transform`;

        this.setInput(node, 'Translate', t.translation);
        this.setInput(node, 'Rotate', t.rotation);
        this.setInput(node, 'Scale', t.scale);

        return node;
    }

    private createConnection(from: Node, fromPort: string, to: Node, toPort: string): NodeConnection {
        const output = from.outputs.find((port) => port.name === fromPort);
        const input = to.inputs.find((port) => port.name === toPort);

        if (!output || !input) {
            throw new Error(
                `[StepHierarchyGraphService] Cannot connect ${from.name}.${fromPort} -> ${to.name}.${toPort}`,
            );
        }

        const connectionId = this.graphCoreService.generateConnectionId();

        const connection: NodeConnection = {
            uuid: this.graphCoreService.generateConnectionUuid(),
            connectionId,

            fromNodeUuid: from.uuid,
            fromNodeId: from.nodeId,

            toNodeUuid: to.uuid,
            toNodeId: to.nodeId,

            fromOutputId: output.id,
            toInputId: input.id,

            fromPortKey: output.attributes?.portKey ?? output.name,
            toPortKey: input.attributes?.portKey ?? input.name,

            type: 'default',
        };

        // Keep the port-level connection state consistent with the graph.
        output.connections.push(String(connectionId));
        input.connected = true;
        input.connectionId = connectionId;

        return connection;
    }

    private setInput(node: Node, name: string, value: number | string | number[]): void {
        const input = node.inputs.find((candidate) => candidate.name === name);

        if (!input) {
            throw new Error(`[StepHierarchyGraphService] ${node.name} has no input "${name}"`);
        }

        input.value = value;
    }

    /** Groups parts by parent and checks every part is reachable from a root exactly once. */
    private indexChildren(meta: StepImportMeta): Map<number, StepPartMeta[]> {
        if (!Array.isArray(meta.parts)) {
            throw new Error('[StepHierarchyGraphService] STEP metadata has no parts array');
        }

        const childrenByParent = new Map<number, StepPartMeta[]>();

        for (const part of meta.parts) {
            const siblings = childrenByParent.get(part.parent_id) ?? [];

            siblings.push(part);
            childrenByParent.set(part.parent_id, siblings);
        }

        const visited = new Set<number>();
        const stack = [0];

        while (stack.length > 0) {
            for (const part of childrenByParent.get(stack.pop()!) ?? []) {
                if (visited.has(part.id)) {
                    throw new Error(`[StepHierarchyGraphService] Duplicate or cyclic STEP part reference: ${part.id}`);
                }

                visited.add(part.id);
                stack.push(part.id);
            }
        }

        if (visited.size !== meta.parts.length) {
            const missing = meta.parts.filter((part) => !visited.has(part.id)).map((part) => part.id);

            throw new Error(
                `[StepHierarchyGraphService] Some STEP parts are not reachable from a root: ${missing.join(', ')}`,
            );
        }

        return childrenByParent;
    }
}
