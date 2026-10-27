import { Injectable } from '@angular/core';
import {
    HeaderAction,
    INodeRenderer,
    Node,
} from '@core/domains/node-graph/types/node-graph.types';

@Injectable({ providedIn: 'root' })
export class GeometryNodeRendererService implements INodeRenderer {
    private readonly categoryColors: Record<string, string> = {
        Primitive: 'bg-blue-600',
    };

    private getCategoryBgClass(category: string): string {
        return this.categoryColors[category] ?? 'bg-neutral-600';
    }

    renderNodeHeader(node: Node): string {
        const bgClass = this.getCategoryBgClass(node.category);

        return `
            <div class="flex grow items-stretch overflow-hidden">
                <span class="relative z-10 w-full pl-3 pr-2 py-1 text-[10px] rounded-bl-lg text-neutral-100 ${bgClass}">
                    ${node.name}
                </span>
            </div>
        `;
    }

    renderNodeBody(_node: Node): null {
        return null;
    }

    getNodeCSSClasses(_node: Node): string {
        return 'geometry-node';
    }

    getHeaderActions(_node: Node): HeaderAction[] {
        return [];
    }

    getNodeComponent(_category: string): any {
        return null;
    }
}
