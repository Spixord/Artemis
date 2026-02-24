import { Injectable } from '@angular/core';
import { GraphNode, HeaderAction, INodeRenderer } from '@core/domains/node-graph/types/node-graph.types';

@Injectable({ providedIn: 'root' })
export class GeometryNodeRendererService implements INodeRenderer {
  renderNodeHeader(node: GraphNode): any {
    return null;
  }

  renderNodeBody(node: GraphNode): any {
    return null;
  }

  getNodeCSSClasses?(node: GraphNode): string {
    // Add geometry-specific styling
    const classes: string[] = ['geometry-node'];

    // Category-based styling
    if (node.category === 'Primitive') {
      classes.push('bg-gradient-to-br from-green-900/40 to-green-800/30');
    } else if (node.category === 'Modifier') {
      classes.push('bg-gradient-to-br from-blue-900/40 to-blue-800/30');
    } else if (node.category === 'Output') {
      classes.push('bg-gradient-to-br from-purple-900/40 to-purple-800/30');
    } else {
      classes.push('bg-neutral-900/60');
    }

    return classes.join(' ');
  }

  getHeaderActions?(node: GraphNode): HeaderAction[] {
    const actions: HeaderAction[] = [];

    // Add execute button for geometry nodes
    if (node.category !== 'Output') {
      actions.push({
        id: 'execute',
        icon: 'play',
        label: 'Execute',
        title: 'Execute this node',
        handler: (nodeId: string) => {
          console.log('[Geometry] Execute node:', nodeId);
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
