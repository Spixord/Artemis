import { Injectable } from '@angular/core';
import { GraphNode, HeaderAction, INodeRenderer } from '@core/domains/node-graph/types/node-graph.types';

@Injectable({ providedIn: 'root' })
export class GeometryNodeRendererService implements INodeRenderer {
    private readonly categoryColors = new Map<string, string>([['Primitive', 'bg-blue-600']]);

    private getCategoryBgClass(category: string): string {
        return this.categoryColors.get(category) ?? 'bg-neutral-600';
    }

    renderNodeHeader(node: GraphNode): string {
        const bgClass = this.getCategoryBgClass(node.category);

        return `
    <div class="flex grow items-stretch overflow-hidden">
      <span class="relative z-10 w-full pl-3 pr-2 py-1 text-[10px] rounded-bl-lg text-neutral-100 ${bgClass}">
        ${node.name}
      </span>
    </div>
  `;
    }

    renderNodeBody(node: GraphNode): any {
        return null;
    }

    getNodeCSSClasses?(node: GraphNode): string {
        const classes: string[] = ['geometry-node'];

        return classes.join(' ');
    }

    getHeaderActions?(node: GraphNode): HeaderAction[] {
        const actions: HeaderAction[] = [];

        // Add execute button for geometry nodes
        if (node.category !== 'Output') {
            actions.push({
                id: 'execute',
                icon: 'lucideEye',
                label: 'Execute',
                title: 'Execute this node',
                handler: (currentNode) => {
                    console.log('[Geometry] Execute node:', currentNode.nodeId);
                    // TODO: Implement node execution
                },
            });
        }

        return actions;
    }

    getNodeComponent(category: string): any {
        return null;
    }
}
