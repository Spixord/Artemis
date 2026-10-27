import { inject, Injectable } from '@angular/core';

import { GraphCoreService } from '@core/domains/node-graph/services/graph-core.service';
import { Node, NodeGraphDomain } from '@core/domains/node-graph/types/node-graph.types';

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
     * Uses the existing StepLoad graph node as the imported-file root.
     * Each assembly/structural node gets a nested Geometry graph containing
     * its immediate children.
     *
     * The caller must have already inserted the StepLoad node into the
     * global Geometry graph and obtained the ImportMeta from the importer.
     */
    materialize(stepLoadNodeUuid: string, meta: StepImportMeta): void {
        const rootGraphId = this.graphCoreService.GLOBAL_GEOMETRY_ID;
        const rootGraph = this.graphCoreService.getGraphForObject(this.DOMAIN, rootGraphId);

        if (!rootGraph) {
            throw new Error('[StepHierarchyGraphService] Global Geometry graph not found');
        }

        const sourceNode = [...rootGraph.nodes.values()].find((candidate) => candidate.uuid === stepLoadNodeUuid);

        if (!sourceNode) {
            throw new Error(
                `[StepHierarchyGraphService] StepLoad node ${stepLoadNodeUuid} not found in global Geometry graph`,
            );
        }

        if (!Array.isArray(meta.parts)) {
            throw new Error('[StepHierarchyGraphService] STEP metadata has no parts array');
        }

        const partIds = new Set(meta.parts.map((part) => part.id));

        for (const part of meta.parts) {
            if (part.parent_id !== 0 && !partIds.has(part.parent_id)) {
                throw new Error(
                    `[StepHierarchyGraphService] Missing parent ${part.parent_id} for STEP part ${part.id}`,
                );
            }
        }

        // Capture old IDs before clearing the old hierarchy so matching
        // parts can retain their numeric IDs during a rebuild.
        const stableNodeIds = new Map<string, number | null>();

        for (const part of meta.parts) {
            const uuid = this.makePartUuid(sourceNode.uuid, part.id);
            stableNodeIds.set(uuid, this.graphCoreService.getNodeIdByUuid(uuid));
        }

        // The STEP file node is both executable (StepLoad) and drillable.
        // Do not mark this root as hierarchy-only.
        this.graphCoreService.updateNodeInGraph(this.DOMAIN, rootGraphId, sourceNode.nodeId, {
            ...sourceNode,
            category: 'nodegraph',
            attributes: {
                ...(sourceNode.attributes ?? {}),
                stepHierarchyRoot: true,
                stepAssetId: meta.asset_id,
                stepFileName: meta.file_name,
            },
        });

        const currentRoot = this.graphCoreService
            .getGraphForObject(this.DOMAIN, rootGraphId)
            ?.nodes.get(sourceNode.nodeId);

        if (!currentRoot) {
            throw new Error('[StepHierarchyGraphService] StepLoad root disappeared during update');
        }

        const rootSubgraphId = currentRoot.subgraphId ?? `${currentRoot.uuid}_step_root`;

        const rootSubgraph = this.graphCoreService.createSubgraphForNode(
            this.DOMAIN,
            rootGraphId,
            currentRoot.uuid,
            rootSubgraphId,
            meta.file_name || currentRoot.name,
        );

        // Refreshes the contents and removes old nested child graphs.
        this.graphCoreService.clearGraphContents(this.DOMAIN, rootSubgraph.id);

        const childrenByParent = new Map<number, StepPartMeta[]>();

        for (const part of meta.parts) {
            const children = childrenByParent.get(part.parent_id) ?? [];
            children.push(part);
            childrenByParent.set(part.parent_id, children);
        }

        const visited = new Set<number>();

        const populateLevel = (parentPartId: number, graphId: string): void => {
            const children = childrenByParent.get(parentPartId) ?? [];

            children.forEach((part, index) => {
                if (visited.has(part.id)) {
                    throw new Error(`[StepHierarchyGraphService] Duplicate or cyclic STEP part reference: ${part.id}`);
                }

                visited.add(part.id);

                const partChildren = childrenByParent.get(part.id) ?? [];
                const isCollection = part.is_assembly || !part.has_geometry;

                // A generated graph node is a UI/hierarchy representation,
                // not a WASM operation. TapeExecutor filters it out below.
                const uuid = this.makePartUuid(currentRoot.uuid, part.id);
                const existingNodeId = stableNodeIds.get(uuid);

                const node: Node = {
                    ...currentRoot,
                    uuid,
                    nodeId: existingNodeId ?? this.graphCoreService.generateNodeId(),
                    name: part.name || `STEP Part ${part.id}`,
                    category: isCollection ? 'nodegraph' : 'object',
                    position: {
                        x: 80,
                        y: 80 + index * 160,
                    },
                    inputs: [],
                    outputs: [],
                    subgraphId: null,
                    collapsed: false,
                    attributes: {
                        stepHierarchy: {
                            hierarchyOnly: true,
                            sourceNodeUuid: currentRoot.uuid,
                            assetId: meta.asset_id,
                            partId: part.id,
                            parentPartId: part.parent_id,
                            partType: isCollection ? 'collection' : 'object',
                            isAssembly: part.is_assembly,
                            isComponent: part.is_component,
                            hasGeometry: part.has_geometry,
                            visible: part.visible,
                            transform: part.transform,
                            worldTransform: part.world_transform,
                        },
                    },
                    dataRefs: undefined,
                };

                this.graphCoreService.addNodeToGraph(this.DOMAIN, graphId, node);

                // Only structural nodes own nested Geometry graphs.
                if (isCollection && partChildren.length > 0) {
                    const childGraphId = `${node.uuid}_subgraph`;

                    const childGraph = this.graphCoreService.createSubgraphForNode(
                        this.DOMAIN,
                        graphId,
                        node.uuid,
                        childGraphId,
                        `Subgraph - ${node.name}`,
                    );

                    this.graphCoreService.clearGraphContents(this.DOMAIN, childGraph.id);
                    populateLevel(part.id, childGraph.id);
                }
            });
        };

        populateLevel(0, rootSubgraph.id);

        if (visited.size !== meta.parts.length) {
            const missing = meta.parts.filter((part) => !visited.has(part.id)).map((part) => part.id);

            throw new Error(
                `[StepHierarchyGraphService] Some STEP parts are not reachable from a root: ${missing.join(', ')}`,
            );
        }
    }

    private makePartUuid(sourceNodeUuid: string, partId: number): string {
        return `step_${sourceNodeUuid}_part_${partId}`.replace(/[^a-zA-Z0-9_]/g, '_');
    }
}
