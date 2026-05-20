import { inject, Injectable } from '@angular/core';
import { GraphNode, HeaderAction, INodeRenderer } from '@core/domains/node-graph/types/node-graph.types';
import { GraphModelService } from './graph-model.service';
import { ShaderNodeComponent } from '@core/domains/materialx/components/materialx-node-editor/material-node/shader-node.component';

@Injectable({ providedIn: 'root' })
export class MaterialXNodeRendererService implements INodeRenderer {
    private graphModelService = inject(GraphModelService);

    renderNodeHeader(node: GraphNode): any {
        return null;
    }

    renderNodeBody(node: GraphNode): any {
        return null;
    }

    getNodeCSSClasses(node: GraphNode): string {
        return node.category === 'material' ? 'materialx-material-node' : '';
    }

    getHeaderActions(node: GraphNode): HeaderAction[] {
        if (node.category !== 'material') {
            return [];
        }

        return [
            {
                id: 'toggle-material',
                label: 'Toggle',
                title: 'Toggle material active',
                handler: (currentNode): void => {
                    // Handled by parent component via customAction output
                },
            },
        ];
    }

    getNodeComponent(category: string): any {
        return ShaderNodeComponent;
    }
}
