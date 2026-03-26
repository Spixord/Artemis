import { Injectable } from '@angular/core';
import { GraphNode, HeaderAction, INodeRenderer } from '@core/domains/node-graph/types/node-graph.types';

@Injectable({ providedIn: 'root' })
export class ModelingNodeRendererService implements INodeRenderer {
  private readonly categoryColors = new Map<string, string>([['Selection', 'bg-rose-800']]);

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

  renderNodeBody(_node: GraphNode): any {
    return null;
  }

  getNodeCSSClasses(_node: GraphNode): string {
    return 'modeling-node';
  }

  getHeaderActions(_node: GraphNode): HeaderAction[] {
    return [];
  }

  getNodeComponent(_category: string): any {
    return null;
  }
}
