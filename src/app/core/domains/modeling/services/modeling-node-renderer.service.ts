import { inject, Injectable } from '@angular/core';
import { GraphNode, HeaderAction, INodeRenderer } from '@core/domains/node-graph/types/node-graph.types';
import { TapeExecutorService } from '@core/domains/node-graph/services/tape-executor.service';

@Injectable({ providedIn: 'root' })
export class ModelingNodeRendererService implements INodeRenderer {
    private readonly categoryColors = new Map<string, string>([
        ['Edit', 'bg-orange-500'],
        ['Input', 'bg-lime-800'],
        ['Output', 'bg-mauve-500'],
        ['Selection', 'bg-rose-800'],
    ]);
    private readonly tapeExecutorService = inject(TapeExecutorService);

    private isDisplayNode(node: GraphNode): boolean {
        return Number(node.nodeId) === this.tapeExecutorService.getDisplayNodeId();
    }

    private getCategoryBgClass(node: GraphNode): string {
        return this.categoryColors.get(node.category) ?? 'bg-neutral-600';
    }

    renderNodeHeader(node: GraphNode): string {
        const bgClass = this.getCategoryBgClass(node);

        return `
            <div class="flex grow items-stretch overflow-hidden">
              <span class="relative z-10 w-full pl-3 pr-2 py-1 text-[10px] rounded-bl-lg text-neutral-100 ${bgClass}">
                ${node.name}
              </span>
            </div>
        `;
    }

    renderNodeBody(_node: GraphNode): any {
        return null;
    }

    getNodeCSSClasses(node: GraphNode): string {
        const activeClass = this.isDisplayNode(node) ? 'modeling-node--active' : '';
        return ['modeling-node', activeClass].filter(Boolean).join(' ');
    }

    getHeaderActions?(node: GraphNode): HeaderAction[] {
        if (node.category === 'Output') {
            return [];
        }

        const active = this.isDisplayNode(node);

        return [
            {
                id: 'execute',
                icon: active ? 'lucideEyeOff' : 'lucideEye',
                label: active ? 'Active' : 'Execute',
                title: active ? 'Current display node' : 'Set as display node',
                handler: (currentNode): void => {
                    this.tapeExecutorService.setDisplayNode(Number(currentNode.nodeId));
                },
            },
        ];
    }

    getNodeComponent(_category: string): any {
        return null;
    }
}
