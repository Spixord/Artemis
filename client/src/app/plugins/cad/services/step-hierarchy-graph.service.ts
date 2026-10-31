import { inject, Injectable } from '@angular/core';

import { GraphCoreService } from '@core/domains/node-graph/services/graph-core.service';
import {
    DataRef,
    Node,
    NodeGraphDomain,
    NodePosition,
    WasmNodeDef,
} from '@core/domains/node-graph/types/node-graph.types';

/** Must match `display_name` of the StepPart declaration in the CAD plugin. */
const STEP_PART_NODE_LABEL = 'Step Part';

/** `dataRefs` key under which the root owner references the stored source file. */
export const STEP_SOURCE_REF_KEY = 'source';

type ImportContext = {
    sourceId: string;
    partDef: WasmNodeDef;
    childrenByParent: Map<number, StepPartMeta[]>;
};

export type StepPartMeta = {
    id: number;
    parent_id: number;
    name: string;
    is_assembly: boolean;
    is_component: boolean;
    has_geometry: boolean;
    visible: boolean;
    transform: number[];
    world_transform: number[];
};

export type StepImportMeta = {
    asset_id: number;
    file_name: string;
    format: string;
    unit: string;
    root_count: number;
    part_count: number;
    vertex_count: number;
    face_count: number;
    bounding_box: [[number, number, number], [number, number, number]];
    parts: StepPartMeta[];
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

        if (!partDef) {
            throw new Error(`[StepHierarchyGraphService] Node "${STEP_PART_NODE_LABEL}" is not registered`);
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
        this.populate(root, rootGraphId, 0, { sourceId, partDef, childrenByParent });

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

        const nodes = new Map<number, Node>();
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

            const node = this.createPartNode(ctx, part, name, position);

            nodes.set(node.nodeId, node);
        });

        // One commit per level; avoids cloning the graph for every node.
        this.graphCoreService.commitGraph(this.DOMAIN, graphId, { ...graph, nodes });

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

    private setInput(node: Node, name: string, value: number | string): void {
        const input = node.inputs.find((candidate) => candidate.name === name);

        if (!input) {
            throw new Error(`[StepHierarchyGraphService] Step Part has no input "${name}"`);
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
