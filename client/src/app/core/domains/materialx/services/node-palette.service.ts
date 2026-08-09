import { inject, Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { NodeDefinition } from '@core/domains/node-graph/types/node-graph.types';
import { MaterialXWasmService } from '@core/domains/materialx/services/materialx-wasm.service';

@Injectable({
    providedIn: 'root',
})
export class NodePaletteService {
    private readonly materialXWasmService = inject(MaterialXWasmService);
    private nodeDefsSubject = new BehaviorSubject<NodeDefinition[]>([]);

    nodeDefs$ = this.nodeDefsSubject.asObservable();

    private categorizedNodes = new Map<string, NodeDefinition[]>();

    get nodeDefs() {
        return this.nodeDefsSubject.value;
    }

    initializeNodeDefinitions(): void {
        const doc = this.materialXWasmService.getDocument;
        const nodeDefs: NodeDefinition[] = [];

        // Get all MaterialX node definitions dynamically
        const allNodeDefs = doc.getNodeDefs() as any[];

        allNodeDefs.forEach((nodeDef: any) => {
            if (nodeDef) {
                const definition = this.createNodeDefinition(nodeDef);
                nodeDefs.push(definition);
            }
        });

        // Get all MaterialX node graphs dynamically
        const allNodeGraphs = doc.getNodeGraphs() as any[];

        allNodeGraphs.forEach((nodeGraph: any) => {
            if (nodeGraph) {
                const definition = this.createNodeGraphDefinition(nodeGraph);
                nodeDefs.push(definition);
            }
        });

        this.categorizeNodes(nodeDefs);

        const standaloneNodes = this.getStandaloneInputsAndOutputs();
        nodeDefs.push(...standaloneNodes);

        this.nodeDefsSubject.next(nodeDefs);
    }

    private createNodeDefinition(nodeDef: any): NodeDefinition {
        return {
            id: nodeDef.getName(),
            name: this.getDisplayName(nodeDef.getName()),
            type: nodeDef.getType(),
            category: nodeDef.getNodeGroup(),
            description: nodeDef.getDocString() || nodeDef.getAttribute('doc') || '',
        };
    }

    private createNodeGraphDefinition(nodeGraph: any): NodeDefinition {
        const nodeGraphId = nodeGraph.getName();
        return {
            id: nodeGraphId,
            name: this.getDisplayName(nodeGraphId),
            category: nodeGraph.getCategory(),
            type: nodeGraph.getType(),
            description: nodeGraph.getDocString() || nodeGraph.getAttribute('doc') || 'Material node graph',
        };
    }

    private categorizeNodes(nodeDefs: NodeDefinition[]): void {
        this.categorizedNodes.clear();

        nodeDefs.forEach((nodeDef) => {
            const category = nodeDef.category;
            if (!this.categorizedNodes.has(category)) {
                this.categorizedNodes.set(category, []);
            }
            this.categorizedNodes.get(category)!.push(nodeDef);
        });
    }

    searchNodes(query: string): NodeDefinition[] {
        const allNodes = this.nodeDefsSubject.value;
        const lowercaseQuery = query.toLowerCase();

        return allNodes.filter(
            (node) =>
                node.name.toLowerCase().includes(lowercaseQuery) ||
                node.category.toLowerCase().includes(lowercaseQuery) ||
                node.description.toLowerCase().includes(lowercaseQuery),
        );
    }

    private getDisplayName(nodeId: string): string {
        return nodeId
            .replace(/^(NG_|IMPL_|IMP_|ND_)/, '')
            .replace(/_/g, ' ')
            .replace(/\b\w/g, (l) => l.toUpperCase())
            .trim();
    }

    private getStandaloneInputsAndOutputs(): NodeDefinition[] {
        const standaloneNodes: NodeDefinition[] = [];
        const typeNames = [
            'float',
            'color3',
            'color4',
            'vector2',
            'vector3',
            'vector4',
            'matrix33',
            'matrix44',
            'string',
            'filename',
            'integer',
            'boolean',
            'BSDF',
            'EDF',
            'VDF',
            'surfaceshader',
            'volumeshader',
            'displacementshader',
            'lightshader',
            'material',
            'none',
            'geomnamearray',
            'stringarray',
            'integerarray',
            'floatarray',
            'color3array',
            'color4array',
            'vector2array',
            'vector3array',
            'vector4array',
            'stringarray',
            'geomname',
        ];
        typeNames.forEach((typeName) => {
            standaloneNodes.push({
                id: `input_${typeName}`,
                name: `${typeName.charAt(0).toUpperCase() + typeName.slice(1)} Input`,
                category: 'input',
                type: typeName,
                description: `Input node for ${typeName} values`,
            });
        });
        typeNames.forEach((typeName) => {
            standaloneNodes.push({
                id: `output_${typeName}`,
                name: `${typeName.charAt(0).toUpperCase() + typeName.slice(1)} Output`,
                category: 'output',
                type: typeName,
                description: `Output node for ${typeName} values`,
            });
        });

        return standaloneNodes;
    }
}
